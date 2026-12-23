"""The request and answer bodies of ``auth.mfa_routes``."""

from pydantic import BaseModel, Field

CODE_MAX = 64
PENDING_MAX = 512


class CodeIn(BaseModel):
    code: str = Field(min_length=1, max_length=CODE_MAX)


class ConfirmIn(CodeIn):
    pending: str = Field(min_length=1, max_length=PENDING_MAX)


class MfaStatus(BaseModel):
    totp_enabled: bool
    recovery_codes_left: int


class EnrollmentStart(BaseModel):
    secret: str  # the manual key (base32)
    otpauth_uri: str
    qr_svg: str
    pending: str  # sent back, with the first code, to confirm


class RecoveryCodes(BaseModel):
    recovery_codes: list[str]
