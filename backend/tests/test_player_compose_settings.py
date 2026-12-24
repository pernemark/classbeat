"""Guard (#1640, ADR 0034): what the code reads for the player's sign-in provider and its events is
what ``compose.prod.player.yaml`` passes, to the service that reads it, and nothing else is.

A setting, a key file or a reader added to the code fails here until the overlay (and the lists
below, with ``scripts/check-prod-compose-player.bash``) has it. The render and the install folder
are checked by ``scripts/check-prod-compose.sh``.
"""

import ast
import re
from pathlib import Path
from typing import Any

import pytest
import yaml

from authtools import make_settings
from classbeat.auth import player_events
from classbeat.auth.oidc import provider
from classbeat.auth.oidc.event_subjects import read_pairwise_key
from classbeat.config import Settings
from oidctools import CLIENT_ID, REDIRECT_URI, write_provider_files

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "backend/src/classbeat"
OVERLAY = "compose.prod.player.yaml"
PREFIX = "CLASSBEAT_"
OURS = re.compile(r"^(oidc|player)_")
DATABASE_URL = "postgresql+psycopg://u@127.0.0.1:1/none"
VALUES = {
    "oidc_player_client_id": CLIENT_ID,
    "oidc_player_redirect_uri": REDIRECT_URI,
    "player_base_url": "https://player.example",
}
# Who reads the settings, and in which service each reader runs.
READERS = {
    "auth/oidc/provider.py": ("web", {"oidc_player_client_id", "oidc_player_redirect_uri"}),
    "auth/player_events.py": ("worker", {"oidc_player_client_id"}),
    "worker/__main__.py": ("worker", {"player_base_url"}),
}


def load(name: str) -> dict[str, Any]:
    return yaml.safe_load((ROOT / name).read_text(encoding="utf-8"))


def passed(service: str) -> set[str]:
    """The settings fields that the overlay passes to ``service``."""
    names = load(OVERLAY)["services"][service]["environment"]
    assert all(name.startswith(PREFIX) for name in names)
    return {name.removeprefix(PREFIX).lower() for name in names}


def mounted(service: str) -> set[str]:
    return set(load(OVERLAY)["services"][service]["secrets"])


def fields() -> set[str]:
    return {name for name in Settings.model_fields if OURS.match(name)}


def attributes_read(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    return {n.attr for n in ast.walk(tree) if isinstance(n, ast.Attribute)} & fields()


def key_files() -> set[str]:
    """Every string constant of the code that names one of the provider's files."""
    found: set[str] = set()
    for path in SOURCE.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Assign) and isinstance(node.value, ast.Constant):
                names = [t.id for t in node.targets if isinstance(t, ast.Name)]
                value = node.value.value
            elif isinstance(node, ast.AnnAssign) and isinstance(node.value, ast.Constant):
                names = [node.target.id] if isinstance(node.target, ast.Name) else []
                value = node.value.value
            else:
                continue
            if isinstance(value, str) and any(name.endswith("_FILE") for name in names):
                found |= {value} if value.startswith(("oidc_", "player_")) else set()
    return found


def test_every_setting_the_code_has_is_passed_and_no_other() -> None:
    assert fields() == set(VALUES)
    assert passed("web") | passed("worker") == fields()


def test_the_readers_are_known_and_each_service_gets_what_its_readers_read() -> None:
    found = {
        path.relative_to(SOURCE).as_posix(): read
        for path in SOURCE.rglob("*.py")
        if (read := attributes_read(path)) and not path.name.startswith("config")
    }
    assert found == {name: read for name, (_, read) in READERS.items()}
    for service in ("web", "worker"):
        assert passed(service) == set().union(*(r for s, r in READERS.values() if s == service))


def test_every_key_file_the_code_names_is_mounted_and_no_other() -> None:
    names = {provider.SECRET_HASH_FILE, provider.PAIRWISE_KEY_FILE, provider.SIGNING_KEYS_FILE}
    assert key_files() == names
    assert mounted("web") | mounted("worker") == names
    assert load(OVERLAY)["secrets"] == {n: {"file": f"./secrets/{n}"} for n in names}


def only(directory: Path, names: set[str]) -> Path:
    """A secrets directory as a service sees it: these of the provider's files, no other."""
    write_provider_files(directory)
    for path in directory.iterdir():
        if path.name not in names:
            path.unlink()
    return directory


def settings_of(service: str, *without: str) -> Settings:
    names = passed(service) - set(without)
    return make_settings(DATABASE_URL, **{name: VALUES[name] for name in names})


def test_web_starts_on_what_the_overlay_gives_it(tmp_path: Path) -> None:
    directory = only(tmp_path, mounted("web"))
    assert provider.load_provider(settings_of("web"), directory) is not None
    assert read_pairwise_key(directory)


@pytest.mark.parametrize("name", ["oidc_player_client_id", "oidc_player_redirect_uri"])
def test_web_needs_each_setting(name: str, tmp_path: Path) -> None:
    directory = only(tmp_path, mounted("web"))
    with pytest.raises(provider.OidcConfigError):
        provider.load_provider(settings_of("web", name), directory)


@pytest.mark.parametrize("name", sorted(mounted("web")))
def test_web_needs_each_file(name: str, tmp_path: Path) -> None:
    directory = only(tmp_path, mounted("web") - {name})
    with pytest.raises(provider.OidcConfigError, match=name):
        provider.load_provider(settings_of("web"), directory)


def test_the_worker_signs_with_what_the_overlay_gives_it_and_needs_all_of_it(
    tmp_path: Path,
) -> None:
    directory = only(tmp_path, mounted("worker"))
    settings = settings_of("worker")
    assert settings.player_base_url == VALUES["player_base_url"]
    assert player_events.load_event_signer(settings, directory) is not None
    with pytest.raises(player_events.EventSignerRefused):
        player_events.load_event_signer(settings_of("worker", "oidc_player_client_id"), directory)
    (directory / provider.SIGNING_KEYS_FILE).unlink()
    with pytest.raises(player_events.EventSignerRefused):
        player_events.load_event_signer(settings, directory)


def test_the_overlay_holds_nothing_else_and_no_value() -> None:
    overlay = load(OVERLAY)
    assert sorted(overlay) == ["secrets", "services"]
    assert sorted(overlay["services"]) == ["web", "worker"]
    for service in overlay["services"].values():
        assert sorted(service) == ["environment", "secrets"]
        for name, value in service["environment"].items():
            assert value == "${" + name.removeprefix(PREFIX) + ":-}"  # unset is off


def test_no_other_production_file_names_any_of_it() -> None:
    files = {path.name for path in ROOT.glob("compose.prod*.y*ml")} - {OVERLAY}
    assert "compose.prod.yaml" in files
    names = re.compile(r"OIDC_|oidc_|PLAYER_|player_")
    for name in sorted(files):
        text = (ROOT / name).read_text(encoding="utf-8")
        code = [line for line in text.splitlines() if not line.lstrip().startswith("#")]
        assert not [line for line in code if names.search(line)], name
