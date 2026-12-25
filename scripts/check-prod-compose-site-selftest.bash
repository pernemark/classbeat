# shellcheck shell=bash
# Self-test of the swag site rules and of the redacted nginx -t summary (repo mode).
# Sourced by check-prod-compose.sh, never run on its own; it shares that script's shell, variables and functions. Part of the check-prod-compose split (#763): no check lives here that is not in the original.
if [[ $mode == repo ]]; then   # the sample and its self-tests (ADR 0020)
check_site "$site" || exit 1
# expect_site_refused SED [FRAGMENT]: the mutated sample must be refused, and with FRAGMENT in the
# message when given (so a mutation that merely fails to parse cannot pass for the rule it is for).
expect_site_refused() {
  sed -E "$1" "$site" > "$tmp/site-mutated.conf"
  if (check_site "$tmp/site-mutated.conf" 2>"$tmp/site-refuse.log"); then
    echo "check-prod-compose: self-test: accepted an unsafe site config: $1" >&2; exit 1
  fi
  if [[ -n "${2:-}" ]] && ! grep -qF -- "$2" "$tmp/site-refuse.log"; then
    cat "$tmp/site-refuse.log" >&2
    echo "check-prod-compose: self-test: refused for another reason than '$2': $1" >&2; exit 1
  fi
}
# The harmless rewrites: the same directives in another layout must still pass (the tokenizer must
# not see a second directive, or lose one, where nginx sees none).
expect_site_accepted() {
  sed -E "$1" "$site" > "$tmp/site-mutated.conf"
  if ! (check_site "$tmp/site-mutated.conf" 2>"$tmp/site-accept.log"); then
    cat "$tmp/site-accept.log" >&2
    echo "check-prod-compose: self-test: refused a valid site config: $1" >&2; exit 1
  fi
}
# shellcheck disable=SC2016  # literal nginx variables, not shell ones
for m in \
  '/proxy_set_header X-Forwarded-For \$remote_addr;/a\    proxy_set_header X-Forwarded-For $http_x_forwarded_for;' \
  '/proxy_set_header X-Forwarded-For \$remote_addr;/a\    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;' \
  '/proxy_set_header X-Forwarded-For \$remote_addr;/a\    proxy_set_header x-forwarded-for "6.6.6.6";' \
  '/proxy_set_header X-Forwarded-For \$remote_addr;/i\    proxy_set_header "X-Forwarded-For" $http_x_forwarded_for;' \
  '/proxy_set_header X-Forwarded-For \$remote_addr;/d' \
  's/proxy_set_header X-Forwarded-For \$remote_addr;/proxy_set_header X-Forwarded-For $http_x_forwarded_for;/' \
  's/^( *)location @classbeat_down \{$/\1server { server_name classbeat.example.test; }\n&/' \
  '$a\server { listen 8443; server_name other.example.test; }' \
  '/include \/config\/nginx\/ssl.conf;/a\    include /config/nginx/proxy.conf;' \
  '/include \/config\/nginx\/ssl.conf;/a\    include /config/nginx/extra-headers.conf;' \
  '/server_tokens off;/d' \
  's/server_tokens off;/server_tokens on;/' \
  '/error_page 502/a\    proxy_intercept_errors on;' \
  '/client_max_body_size 1m;/d' \
  '/client_max_body_size 1m;/a\    client_max_body_size 100m;' \
  '/add_header Strict-Transport-Security/a\    add_header Content-Security-Policy "default-src *" always;' \
  's/proxy_buffering off;/proxy_buffering on;/' \
  '/return 502/a\        add_header Cache-Control "no-store" always;' \
  's/real_ip_header CF-Connecting-IP;/real_ip_header X-Forwarded-For;/' \
  '/include \/config\/nginx\/cf_real-ip.conf;/d' \
  's/^( *)location \/ \{$/&\n        if ($host) { return 200; }/' \
  's/proxy_set_header X-Forwarded-For \$remote_addr;/proxy_set_header X-Forwarded-For $remote_addr/'; do
  expect_site_refused "$m"
done
# The four spellings of a second X-Forwarded-For that the line-based check missed (#500), each with
# the visitor-chosen value and with $remote_addr, and a location that carries the header itself.
# shellcheck disable=SC2016  # literal nginx variables, not shell ones
for v in '$http_x_forwarded_for' '$remote_addr'; do
  one='exactly one proxy_set_header X-Forwarded-For (found 2)'
  # (a) a second directive on the line of X-Forwarded-Proto, after the overwrite
  expect_site_refused 's/^( *proxy_set_header X-Forwarded-Proto https;)$/\1 proxy_set_header X-Forwarded-For '"$v"';/' "$one"
  # (b) the directive split over two lines (after its name, and before its value)
  expect_site_refused 's/^( *proxy_set_header X-Forwarded-Proto https;)$/\1\n    proxy_set_header\n        X-Forwarded-For '"$v"';/' "$one"
  expect_site_refused 's/^( *proxy_set_header X-Forwarded-Proto https;)$/\1\n    proxy_set_header X-Forwarded-For\n        '"$v"';/' "$one"
  # (c) after a quoted "#" (and after a "#" inside a token) that a comment stripper would cut at
  expect_site_refused 's/^( *proxy_set_header Host \$host;)$/\1\n    proxy_set_header X-Real-IP "#"; proxy_set_header X-Forwarded-For '"$v"';/' "$one"
  expect_site_refused 's/^( *proxy_set_header Host \$host;)$/\1\n    proxy_set_header X-Real-IP a#b; proxy_set_header X-Forwarded-For '"$v"';/' "$one"
  # (d) a one-line location block, and a multi-line one: a location's own proxy_set_header replaces
  # every inherited one, so it is refused whatever it sets
  expect_site_refused 's/^( *)location @classbeat_down \{$/\1location \/api\/ { proxy_set_header X-Forwarded-For '"$v"'; proxy_pass http:\/\/$upstream_classbeat:8000; }\n&/' \
    'a location sets proxy_set_header'
  expect_site_refused 's/^( *)location \/ \{$/&\n        proxy_set_header\n            X-Forwarded-For '"$v"';/' \
    'a location sets proxy_set_header'
done
# Permissions-Policy and passkeys (ADR 0019 section 11, W8): `()` or `*` for either publickey
# feature is refused, in either case and in a second header; (self) and leaving them out pass.
pp_msg='Permissions-Policy must leave'
for f in publickey-credentials-get publickey-credentials-create; do
  expect_site_refused 's/usb=\(\)"/usb=(), '"$f"'=()"/' "$pp_msg $f"
  expect_site_refused 's/usb=\(\)"/usb=(), '"$f"'=*"/' "$pp_msg $f"
  expect_site_refused 's/usb=\(\)"/usb=(), '"$f"'=( )"/' "$pp_msg $f"
  expect_site_refused 's/usb=\(\)"/usb=(), '"$f"'=(\\"https:\/\/a.example\\")"/' "$pp_msg $f"
  expect_site_refused '/add_header Permissions-Policy/a\    add_header Permissions-Policy "'"$f"'=()" always;' "$pp_msg $f"
  expect_site_accepted 's/usb=\(\)"/usb=(), '"$f"'=(self)"/'
  expect_site_accepted 's/usb=\(\)"/usb=(), '"$f"'=(self \\"https:\/\/a.example\\")"/'
done
expect_site_refused 's/usb=\(\)"/usb=(), PublicKey-Credentials-Get=()"/' "$pp_msg publickey-credentials-get"
expect_site_accepted 's/usb=\(\)"/usb=(), publickey-credentials-get=(self), publickey-credentials-create=(self)"/'
# A backslash inside a quoted string (#470, review of #592): `\\"` ends the string after one backslash
# (sed turns the four backslashes below into two, nginx reads two as one), so the second
# X-Forwarded-For after it is a real directive.
# shellcheck disable=SC2016  # literal nginx variables, not shell ones
expect_site_refused 's/^( *proxy_set_header Host \$host;)$/\1\n    proxy_set_header X-Real-IP "a\\\\"; proxy_set_header X-Forwarded-For $http_x_forwarded_for;/' \
  'exactly one proxy_set_header X-Forwarded-For (found 2)'
# A location that sets some other header drops the server-level overwrite from what it forwards.
# shellcheck disable=SC2016  # literal nginx variables, not shell ones
expect_site_refused 's/^( *)location @classbeat_down \{$/\1location \/api\/ { proxy_set_header Host $host; proxy_pass http:\/\/$upstream_classbeat:8000; }\n&/' \
  'a location sets proxy_set_header'
# shellcheck disable=SC2016  # literal nginx variables, not shell ones
for m in \
  's/proxy_set_header X-Forwarded-For \$remote_addr;/proxy_set_header\n        "x-forwarded-for"\n        ${remote_addr}; # proxy_set_header X-Forwarded-For $http_x_forwarded_for;/' \
  's/^( *proxy_set_header Host \$host;)$/\1\n    proxy_set_header X-Real-IP "a # b ; proxy_set_header X-Forwarded-For x"; proxy_set_header X-Real-Host a#b;/' \
  's/^( *)location @classbeat_down \{$/\1location = \/health { return 200 "ok"; }\n&/' \
  's/^( *proxy_set_header X-Forwarded-Proto https;)$/\1 # proxy_set_header X-Forwarded-For $http_x_forwarded_for;/' \
  's/^( *proxy_set_header Host \$host;)$/\1\n    proxy_set_header X-Real-IP "a \\" ; proxy_set_header X-Forwarded-For x";/' \
  's/^( *proxy_set_header Host \$host;)$/\1\n    proxy_set_header X-Real-IP a\\;proxy_set_header X-Forwarded-For x;/'; do
  expect_site_accepted "$m"
done
# The access log names a request only by its path (#1648): each way back to an address with its query,
# and each way around the map, is refused.
# shellcheck disable=SC2016  # literal nginx variables, not shell ones
{
  named='the access log names a request only by $classbeat_path'
  for v in uri request request_uri document_uri args query_string http_referer http_cookie arg_code host classbeat_plain; do
    expect_site_refused 's/"\$request_method \$classbeat_path"/"$request_method $'"$v"'"/' 'log_format holds a variable'
    expect_site_refused 's/\$upstream_connect_time'\'';$/$upstream_connect_time ${'"$v"'}'\'';/' 'log_format holds a variable'
  done
  for m in \
    's/ classbeat_noquery;$/;/' \
    's/ classbeat_noquery;$/ combined;/' \
    '/^    access_log /d' \
    's/^( *)location \/ \{$/&\n        access_log \/config\/log\/nginx\/other.log combined;/' \
    's/^( *)location \/ \{$/&\n        access_log off;/' \
    's/^( *)location \/ \{$/&\n        access_log \/config\/log\/nginx\/classbeat.access.log classbeat_noquery;/' \
    's/^    access_log .*$/    access_log off;/' \
    's/^    access_log .*$/&\n&/' \
    's/^    access_log .*$/&\n    access_log \/config\/log\/nginx\/second.log classbeat_noquery;/' \
    's/\/classbeat\.access\.log /\/$classbeat_path.log /' \
    's/\/classbeat\.access\.log /\/$http_host.access.log /' \
    's/\/classbeat\.access\.log /\/other.access.log /' \
    's/^    access_log \S+ /    access_log syslog:server=192.0.2.1 /' \
    's/ classbeat_noquery;$/ classbeat_noquery buffer=32k;/' \
    's/ classbeat_noquery;$/ classbeat_noquery if=$arg_log;/' \
    '/^log_format /i\log_format second "$status";' \
    's/^log_format classbeat_noquery /log_format "$status" /' \
    's/^( *)location \/ \{$/\1location ~ "^(?<classbeat_path>\/.*)" { return 404; }\n&/' \
    's/^( *)location \/ \{$/\1location ~ "^(?P<classbeat_path>\/.*)" { return 404; }\n&/' \
    's/^( *)location \/ \{$/\1location ~ "^(?'\'\\\\\'\''classbeat_path'\'\\\\\'\''\/.*)" { return 404; }\n&/' \
    's/^( *)location \/ \{$/\1location ~ "^(?<Classbeat_Path>\/.*)" { return 404; }\n&/' \
    's/^( *)location \/ \{$/\1location ~ "^(?<status>\/.*)" { return 404; }\n&/' \
    's/^    server_tokens off;$/&\n    rewrite "^(?<classbeat_path>.*)$" $1;/' \
    's/^    server_tokens off;$/&\n    set $ssl_cipher $request_uri;/' \
    's/^    server_tokens off;$/&\n    set $ssl_cipher x;/' \
    's/^    server_tokens off;$/&\n    set $mine $request_uri;/' \
    's/^    server_tokens off;$/&\n    set "$Classbeat_Path" x;/' \
    's/^map \$request_uri /map $uri /' \
    's/^map \$request_uri \$classbeat_path /map $request_uri $other /' \
    's/^    default other;$/    default $request_uri;/' \
    '/^    default other;$/d' \
    '/^    default other;$/a\    "~reset" $request_uri;' \
    's/\[A-Za-z0-9\/\._-\]/[A-Za-z0-9\/._%-]/' \
    's/_-\]\*\)"/_-]*.*)"/' \
    '/^log_format /i\map $request_uri $second { default $request_uri; }' \
    's/^    server_tokens off;$/&\n    set $classbeat_path $request_uri;/'; do
    expect_site_refused "$m" "$named"
  done
  expect_site_accepted 's/\$request_time /$request_time $upstream_response_time ${ssl_protocol} /'
  expect_site_accepted 's/^(    access_log .*) classbeat_noquery;$/\1\n        "classbeat_noquery";/'
}
# No error log (#1672): nginx names the whole request line in it, at every level.
# shellcheck disable=SC2016  # literal nginx variables, not shell ones
for m in \
  '/^    error_log /d' \
  's/ emerg;$/ debug;/' 's/ emerg;$/ crit;/' 's/ emerg;$/;/' \
  's/^    error_log .*$/    error_log \/config\/log\/nginx\/error.log emerg;/' \
  's/^    error_log .*$/    error_log \/config\/log\/nginx\/error.log crit;/' \
  's/^    error_log .*$/    error_log \/config\/log\/nginx\/classbeat.error.log;/' \
  's/^    error_log .*$/    error_log stderr emerg;/' \
  's/^    error_log .*$/    error_log syslog:server=192.0.2.1 emerg;/' \
  's/^    error_log .*$/&\n    error_log \/config\/log\/nginx\/error.log debug;/' \
  's/^    error_log .*$/&\n&/' \
  's/^( *)location \/ \{$/&\n        error_log \/config\/log\/nginx\/error.log;/'; do
  expect_site_refused "$m" 'exactly one error_log, in the server: error_log /dev/null emerg;'
done
# Nothing else may write a log, keep an address or set a variable: what the check does not know, it refuses.
# shellcheck disable=SC2016  # literal nginx variables, not shell ones
for m in 'rewrite_log on;' 'log_subrequest on;' 'log_not_found on;' 'auth_request_set $classbeat_path $request_uri;' \
  'auth_request /check;' 'mirror /copy;' 'proxy_store on;' 'client_body_in_file_only on;' 'perl_set $a b;' 'js_set $a b;' \
  'open_log_file_cache max=9;' 'proxy_temp_path /config/log;' 'fastcgi_pass 127.0.0.1:9000;' 'debug_connection 127.0.0.1;'; do
  expect_site_refused 's/^    server_tokens off;$/&\n    '"${m//\//\\/}"'/' 'a directive the check does not know'
done
for m in 'alias \/config\/log\/nginx\/;' 'root \/config\/log;' 'root \/config;' 'root \/;' 'alias \/config\/www\/..\/log\/;' \
  'root "\/config\/log";' 'alias \/config\/$arg_f;' 'root log;' 'alias \/var\/log\/nginx\/;'; do
  expect_site_refused 's/^( *)location \/ \{$/\1location \/files\/ { '"$m"' }\n&/' 'files are served from /config/www only'
done
for m in '\/files' '= \/files' '^~ \/files' '"\/files"' '~ ^\/files'; do
  expect_site_refused 's/^( *)location \/ \{$/\1location '"$m"' { alias \/config\/www\/files\/; }\n&/' 'a location with an alias ends in a slash, like its folder'
done
expect_site_refused 's/proxy_cache off;/proxy_cache mine;/' 'proxy_cache off only'
expect_site_refused '/^log_format /i\proxy_cache_path /config/cache keys_zone=mine:1m;' 'a directive the check does not know'
# The refusal names the line, and no word of the file.
word="CANARY$RANDOM$RANDOM"
expect_site_refused 's/^    server_tokens off;$/&\n    '"$word"' "'"$word"'";/' "line $(( $(grep -n '^    server_tokens off;$' "$site" | cut -d: -f1) + 1 )): a directive the check does not know"
! grep -qF -- "$word" "$tmp/site-refuse.log" \
  || { echo "check-prod-compose: self-test: the refusal of a site config quotes the file" >&2; exit 1; }
# An owner's sound file: what the runbook (sections 6b, 6c, 7 and 8) says is theirs to change.
for m in \
  's/^( *)location \/ \{$/\1location \/files\/ { alias \/config\/www\/files\/; }\n\1location = \/mine.txt { root \/config\/www; }\n\1location ^~ \/b\/ { alias "\/config\/www\/"; }\n\1location = \/a.txt { alias \/config\/www\/a.txt; }\n&/' \
  's/^    listen 443 .*$/    listen 443 ssl default_server backlog=512;/' \
  's/^    server_name .*$/    server_name ride.example.test;/' \
  's/^    set \$upstream_classbeat .*$/    set $upstream_classbeat 127.0.0.1;/; s/:8000;/:8080;/' \
  's/^    set \$upstream_classbeat .*$/    set $upstream_app 192.0.2.7;/; s/\$upstream_classbeat:8000;/$upstream_app:18000;/' \
  's/http:\/\/\$upstream_classbeat:8000;/http:\/\/192.0.2.7:8080;/; /^    set \$upstream_classbeat/d' \
  's/^    server_tokens off;$/&\n    resolver 127.0.0.11 valid=30s;/' \
  '/add_header Permissions-Policy/d; /add_header Cross-Origin-/d; /add_header X-Content-Type-Options/d' \
  's/^    server_tokens off;$/&\n    add_header X-Robots-Tag "noindex" always;/' \
  's/^    server_tokens off;$/&\n    http2 on;\n    keepalive_timeout 30s;\n    send_timeout 20s;\n    gzip on;\n    gzip_types text\/css;/' \
  's/^    server_tokens off;$/&\n    allow 192.0.2.0\/24;\n    deny all;\n    auth_basic "Closed";\n    auth_basic_user_file \/config\/nginx\/.htpasswd;/' \
  's/^    server_tokens off;$/&\n    ssl_protocols TLSv1.3;\n    ssl_session_timeout 1d;/' \
  '/^log_format /i\limit_req_zone $binary_remote_addr zone=mine:1m rate=20r\/s;' \
  's/^( *)location \/ \{$/\1location ~ ^\/(?:sv|en)\/(?!old).*\\.html$ { proxy_pass http:\/\/$upstream_classbeat:8000; proxy_send_timeout 90s; }\n&/'; do
  expect_site_accepted "$m"
done
# DNS only (section 8): the owner's file has neither Cloudflare line; the sample keeps both.
sed -E '/cf_real-ip\.conf;$/d; /^    real_ip_header /d' "$site" > "$tmp/site-mutated.conf"
check_site "$tmp/site-mutated.conf" live || { echo "check-prod-compose: self-test: refused an owner's file without the Cloudflare lines" >&2; exit 1; }
# nginx_log_summary prints no word of the log (#470): a planted canary in every place nginx quotes
# file content must not appear; the level and the site file's line number must.
canary="CANARY-$RANDOM$RANDOM-not-to-be-printed"
{
  printf 'nginx: [emerg] unknown directive "%s" in /config/nginx/proxy-confs/classbeat.subdomain.conf:12\n' "$canary"
  printf 'nginx: [warn] "%s" in /config/nginx/ssl.conf:3\n' "$canary"
  printf '%s\n' "$canary"
  printf 'nginx: configuration file /check/nginx.conf test failed (%s)\n' "$canary"
} > "$tmp/nginx-canary.log"
nginx_log_summary "$tmp/nginx-canary.log" 2> "$tmp/nginx-summary.log"
if grep -qF -- "$canary" "$tmp/nginx-summary.log" \
  || ! grep -qF 'nginx -t: emerg at line 12 of the site config' "$tmp/nginx-summary.log" \
  || ! grep -qF 'nginx -t: warn at no site config line' "$tmp/nginx-summary.log" \
  || [[ "$(wc -l < "$tmp/nginx-summary.log")" -ne 2 ]]; then
  echo "check-prod-compose: self-test: the nginx -t summary is not the bounded, redacted one" >&2; exit 1
fi
for _ in 1 2 3 4 5 6 7; do printf 'nginx: [emerg] "%s" in /x/classbeat.subdomain.conf:1\n' "$canary"; done > "$tmp/nginx-canary.log"
nginx_log_summary "$tmp/nginx-canary.log" 2> "$tmp/nginx-summary.log"
if grep -qF -- "$canary" "$tmp/nginx-summary.log" || [[ "$(wc -l < "$tmp/nginx-summary.log")" -ne 6 ]] \
  || ! grep -qF 'nginx -t: 2 more error lines' "$tmp/nginx-summary.log"; then
  echo "check-prod-compose: self-test: the nginx -t summary is not bounded to 5 lines" >&2; exit 1
fi
nginx_site_t "$site" || exit 1
# And nginx itself keeps the rule: the sample serves one request for each way a rewritten link can
# carry a value, and its access log holds every path and no value.
value="mk$RANDOM$RANDOM"
marks=('?t=' '%3Ft=' '%3ft=' '%253Ft=' '%23token=' '%2523token=' ';t=' '%3Bt=' '&t=' '%26t=' ',' ':' '=' '+' '~' '@'
  '%20' '%0A' '%C2%85' '%E2%80%A8' '%EF%BC%9F' '%FF' '%22' '|')
# shellcheck disable=SC2016  # $1 and the rest belong to the shell in the container
if ! nginx_site_run 'nginx -c /check/nginx.conf
  for m in '"$(printf "'%s' " "${marks[@]}")"'; do
    curl -gsk --path-as-is -o /dev/null -A '"$value"' -e "https://x.test/'"$value"'" -b "c='"$value"'" "https://127.0.0.1/reset${m}'"$value"'" &
  done
  wait $(jobs -p); nginx -s quit -c /check/nginx.conf; sleep 1; cat /config/log/nginx/classbeat.access.log' > "$tmp/nginx-access.log" 2>/dev/null \
  || [[ "$(grep -cE '"GET /reset" [0-9]{3} ' "$tmp/nginx-access.log")" -ne ${#marks[@]} ]] \
  || grep -qF -- "$value" "$tmp/nginx-access.log"; then
  echo "check-prod-compose: self-test: the sample's access log does not name each request by its path alone" >&2; exit 1
fi
# Every way a request can fail (#1672): the app is not found, refuses, closes or is too slow, a limit,
# a body too large, too slow or that cannot be kept, and the redirect on port 80 with the runbook's lines. In the shape
# of swag's configuration, no log nor nginx's own output holds the value, and the access log names each
# with its status. Without those lines it does: the second run shows that the first can fail.
redirect="$(awk '/^   ```nginx$/ { on = 1; next } /^   ```$/ { on = 0 } on' "$runbook")"
site_failures() {   # site_failures SITE_SED REDIRECT_LINES
  sed -E "/listen \[::\]:443/d; s/^(    client_body_timeout) .*/\1 1s;/; $1"'
    s/^( *)location \/ \{$/\1location \/refused { proxy_pass http:\/\/127.0.0.1:9; }\
\1location \/slow { proxy_pass http:\/\/127.0.0.1:8001; proxy_read_timeout 1s; }\
\1location \/closed { proxy_pass http:\/\/127.0.0.1:8002; }\
\1location \/limited { limit_req zone=one; proxy_pass http:\/\/127.0.0.1:8002; }\
&/' "$site" > "$tmp/nginx/site.conf"
  # shellcheck disable=SC2016  # literal nginx variables, not shell ones
  printf '%s\n' 'error_log /config/log/nginx/error.log;' 'events {}' 'http {' 'resolver 127.0.0.11; resolver_timeout 1s;' \
    'access_log /config/log/nginx/access.log;' 'limit_req_zone $server_name zone=one:1m rate=1r/m;' \
    'server { listen 8002; access_log off; return 444; }' "server { listen 80 default_server; $2" \
    'location / { return 301 https://$host$request_uri; } }' \
    'include /config/nginx/proxy-confs/classbeat.subdomain.conf;' '}' > "$tmp/nginx/nginx.conf"
  # shellcheck disable=SC2016  # $u and the rest belong to the shell in the container
  nginx_site_run 'v='"$value"'
    perl -MIO::Socket::INET -e "\$s = IO::Socket::INET->new(Listen => 9, LocalAddr => q(127.0.0.1:8001)) or die; sleep 60" &
    nginx -c /check/nginx.conf
    ask() { curl -gsk --max-time 20 -o /dev/null "$@" || true; }
    for p in away refused slow closed limited limited; do ask "https://127.0.0.1/$p/reset%3Ft=$v"; done
    head -c 2000000 /dev/zero > /tmp/large; head -c 200000 /dev/zero > /tmp/kept
    ask --data-binary @/tmp/large "https://127.0.0.1/large/reset%3Ft=$v"
    (printf a; sleep 3; printf b) | ask --http1.1 -X POST -H "Content-Length: 100" -H "Transfer-Encoding:" -T - "https://127.0.0.1/late/reset%3Ft=$v"
    rm -rf /var/cache/nginx/client_temp; ask --data-binary @/tmp/kept "https://127.0.0.1/kept/reset%3Ft=$v"
    ask "http://127.0.0.1/redirected/reset%3Ft=$v"
    nginx -s quit -c /check/nginx.conf; sleep 1; cat /config/log/nginx/*' > "$tmp/nginx-failures.log" 2>&1
}
failed_as() { grep -qE "\"[A-Z]+ /$1/reset\" $2\$" "$tmp/nginx-failures.log"; }   # PATH 'STATUS BYTES SECONDS APP-STATUS APP-CONNECT'
t='[0-9]+ [0-9.]+'
if [[ "$redirect" != *'access_log off;'*'error_log /dev/null emerg;'* ]] || ! site_failures '' "$redirect" \
  || grep -qF -- "$value" "$tmp/nginx-failures.log" \
  || ! failed_as away "502 $t (502|-) -" || ! failed_as refused "502 $t 502 -" || ! failed_as slow "504 $t 504 [0-9.]+" \
  || ! failed_as closed "502 $t 502 [0-9.]+" || ! failed_as limited "503 $t - -" || ! failed_as large "413 $t - -" \
  || ! failed_as late "408 $t - -" || ! failed_as kept "500 $t - -"; then
  echo "check-prod-compose: self-test: a failed request stands in a log with more than its path, or not in the access log" >&2; exit 1
fi
site_failures '/^    error_log /d;' '' || exit 1
for p in away refused slow closed limited large late kept redirected; do
  [[ $p == late ]] && continue   # nginx tells a slow body at the info level only
  grep -qF -- "/$p/reset%3Ft=$value" "$tmp/nginx-failures.log" \
    || { echo "check-prod-compose: self-test: without the log settings, /$p should stand whole in a log; the test above shows nothing" >&2; exit 1; }
done
fi
