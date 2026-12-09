#!/usr/bin/env bash
set -euo pipefail

readonly REMOTE="${1:-origin}"
readonly REPOSITORY_PATTERN='[:/]ReviewStage/vespin(\.git)?/?$'
readonly CI_FILE=".github/workflows/ci.yml"
BRANCHES=("agent/host-only-p01-host-image" "agent/host-only-p02b-check-tools")
OLD_HEADS=("cd39179ef2df9dc9a16636e5534cd585f8cc3d0b" "e53bd110149403fd9115e43046935835d906dd46")
NEW_TREES=("426c2ea2e6b39f6097d9d38841107bcf5bdc3cf8" "c91ba1bafbee40d52fdb3f615912ec715c2bfeef")
PATCH_SHA256=("75d6691d79a2094e6931103cec4bc70e26915623e85592a7c713807ee42dbc10" "61fa5989de2ec00019370727587fa86b56e68a131b39e099e1c04f23892a5085")
readonly REF_SPACE="refs/push-host-only-ci"

patch_0() {
  base64 --decode <<'PATCH_0'
RnJvbSA3Yjg3NmEyMjdlMWNlNTQ4YjE2YTdiZGEyZGJkMjAwNTQ1Y2M4YWI1IE1vbiBTZXAgMTcg
MDA6MDA6MDAgMjAwMQpGcm9tOiBDaGFybGVzIFBhbiA8MzAyNDUwNzArY2hhcmxlc2xwYW5AdXNl
cnMubm9yZXBseS5naXRodWIuY29tPgpEYXRlOiBXZWQsIDkgRGVjIDIwMjYgMDI6MTY6MTMgKzAw
MDAKU3ViamVjdDogW1BBVENIIDEvMl0gY2k6IGJ1aWxkIHRoZSBob3N0IGFnZW50IGltYWdlIGZv
ciBhbWQ2NCBhbmQgYXJtNjQKCkNvLWF1dGhvcmVkLWJ5OiB2ZXNwaW4tYWdlbnRbYm90XSA8MzM5
ODcwMDg5K3Zlc3Bpbi1hZ2VudFtib3RdQHVzZXJzLm5vcmVwbHkuZ2l0aHViLmNvbT4KQ28tQXV0
aG9yZWQtQnk6IENsYXVkZSBPcHVzIDUuNSA8bm9yZXBseUBhbnRocm9waWMuY29tPgotLS0KIC5n
aXRodWIvd29ya2Zsb3dzL2NpLnltbCB8IDU2ICsrKysrKysrKysrKysrKysrKysrKysrKysrKysr
KysrKysrKysrKy0KIDEgZmlsZSBjaGFuZ2VkLCA1NSBpbnNlcnRpb25zKCspLCAxIGRlbGV0aW9u
KC0pCgpkaWZmIC0tZ2l0IGEvLmdpdGh1Yi93b3JrZmxvd3MvY2kueW1sIGIvLmdpdGh1Yi93b3Jr
Zmxvd3MvY2kueW1sCmluZGV4IGZkZDdlZTdmY2MuLjhhM2E2ZGQwZDkgMTAwNjQ0Ci0tLSBhLy5n
aXRodWIvd29ya2Zsb3dzL2NpLnltbAorKysgYi8uZ2l0aHViL3dvcmtmbG93cy9jaS55bWwKQEAg
LTE5OCw2ICsxOTgsNjAgQEAgam9iczoKICAgICAgICAgICBSVU5fSU1BR0U6ICR7eyBzdGVwcy5z
dGFnZS5vdXRwdXRzLnJ1bi1pbWFnZSB9fQogICAgICAgICAgIERJR0VTVDogJHt7IHN0ZXBzLm9w
dGltaXplZC5vdXRwdXRzLmRpZ2VzdCB9fQogCisgIGFnZW50LWltYWdlLWhvc3Q6CisgICAgbmFt
ZTogQWdlbnQgaW1hZ2UgKGhvc3QsICR7eyBtYXRyaXguYXJjaCB9fSkKKyAgICBydW5zLW9uOiAk
e3sgbWF0cml4LnJ1bm5lciB9fQorICAgIHRpbWVvdXQtbWludXRlczogNDUKKyAgICBwZXJtaXNz
aW9uczoKKyAgICAgIGNvbnRlbnRzOiByZWFkCisgICAgICBwdWxsLXJlcXVlc3RzOiByZWFkCisg
ICAgc3RyYXRlZ3k6CisgICAgICBmYWlsLWZhc3Q6IGZhbHNlCisgICAgICBtYXRyaXg6CisgICAg
ICAgIGluY2x1ZGU6CisgICAgICAgICAgLSBhcmNoOiBhbWQ2NAorICAgICAgICAgICAgcnVubmVy
OiB1YnVudHUtMjQuMDQKKyAgICAgICAgICAtIGFyY2g6IGFybTY0CisgICAgICAgICAgICBydW5u
ZXI6IHVidW50dS0yNC4wNC1hcm0KKyAgICBzdGVwczoKKyAgICAgIC0gbmFtZTogTG9vayBmb3Ig
YSBjaGFuZ2UgdG8gdGhlIGltYWdlCisgICAgICAgIGlkOiBjaGFuZ2VkCisgICAgICAgIHJ1bjog
fAorICAgICAgICAgIGNhc2UgIiRFVkVOVCIgaW4KKyAgICAgICAgICAgIHB1bGxfcmVxdWVzdCkg
ZmlsZXM9JChnaCBhcGkgLS1wYWdpbmF0ZSAicmVwb3MvJEdJVEhVQl9SRVBPU0lUT1JZL3B1bGxz
LyRQUi9maWxlcyIgLS1qcSAnLltdLmZpbGVuYW1lJykgOzsKKyAgICAgICAgICAgIG1lcmdlX2dy
b3VwKSBmaWxlcz0kKGdoIGFwaSAicmVwb3MvJEdJVEhVQl9SRVBPU0lUT1JZL2NvbXBhcmUvJEJB
U0UuLi4kSEVBRCIgLS1qcSAnLmZpbGVzW10uZmlsZW5hbWUnKSA7OworICAgICAgICAgICAgKikg
ZmlsZXM9LmdpdGh1Yi93b3JrZmxvd3MvY2kueW1sIDs7CisgICAgICAgICAgZXNhYworICAgICAg
ICAgIGlmIFsgIiQocHJpbnRmICclc1xuJyAiJGZpbGVzIiB8IHdjIC1sKSIgLWdlIDMwMCBdIHx8
IHByaW50ZiAnJXNcbicgIiRmaWxlcyIgXAorICAgICAgICAgICAgfCBncmVwIC1FcSAnXihhcHBz
L3dlYi9hZ2VudC1pbWFnZS98YXBwcy93ZWIvc2NyaXB0cy9hZ2VudC1pbWFnZVwudHMkfHBhY2th
Z2VzL2FnZW50LXJ1bm5lci9zcmMvKHBpbnN8YWd5LWluc3RhbGwpXC50cyR8cGFja2FnZXMvYWdl
bnQtcnVubmVyL3NjcmlwdHMvcHJvZmlsZXItYmluYXJ5XC5tanMkfFwuZ2l0aHViL3dvcmtmbG93
cy9jaVwueW1sJCknOyB0aGVuCisgICAgICAgICAgICBlY2hvICJidWlsZD10cnVlIiA+PiAiJEdJ
VEhVQl9PVVRQVVQiCisgICAgICAgICAgZmkKKyAgICAgICAgZW52OgorICAgICAgICAgIEdIX1RP
S0VOOiAke3sgZ2l0aHViLnRva2VuIH19CisgICAgICAgICAgRVZFTlQ6ICR7eyBnaXRodWIuZXZl
bnRfbmFtZSB9fQorICAgICAgICAgIFBSOiAke3sgZ2l0aHViLmV2ZW50LnB1bGxfcmVxdWVzdC5u
dW1iZXIgfX0KKyAgICAgICAgICBCQVNFOiAke3sgZ2l0aHViLmV2ZW50Lm1lcmdlX2dyb3VwLmJh
c2Vfc2hhIH19CisgICAgICAgICAgSEVBRDogJHt7IGdpdGh1Yi5ldmVudC5tZXJnZV9ncm91cC5o
ZWFkX3NoYSB9fQorICAgICAgLSB1c2VzOiBhY3Rpb25zL2NoZWNrb3V0QGQyMzQ0MWE0OGU1MTZi
NmMzNGFlYTRmYTQxNTUxYTMwZTMwYWY4MDMgIyB2NgorICAgICAgICBpZjogc3RlcHMuY2hhbmdl
ZC5vdXRwdXRzLmJ1aWxkID09ICd0cnVlJworICAgICAgLSB1c2VzOiAuLy5naXRodWIvYWN0aW9u
cy9zZXR1cAorICAgICAgICBpZjogc3RlcHMuY2hhbmdlZC5vdXRwdXRzLmJ1aWxkID09ICd0cnVl
JworICAgICAgLSBuYW1lOiBTdGFnZSB0aGUgYnVpbGQgY29udGV4dAorICAgICAgICBpZjogc3Rl
cHMuY2hhbmdlZC5vdXRwdXRzLmJ1aWxkID09ICd0cnVlJworICAgICAgICBydW46IHwKKyAgICAg
ICAgICBwbnBtIC0tZmlsdGVyIEByZXBvL2FnZW50LXJ1bm5lciBidWlsZAorICAgICAgICAgIHBu
cG0gLS1zaWxlbnQgLS1maWx0ZXIgQHJlcG8vd2ViIGFnZW50LWltYWdlIC0taG9zdCAiJFJVTk5F
Ul9URU1QL2FnZW50LWltYWdlIgorICAgICAgLSB1c2VzOiBkb2NrZXIvc2V0dXAtYnVpbGR4LWFj
dGlvbkA4ZDI3NTBjNjhhNDI0MjJjMTRlODQ3ZmU2YzhhYzA0MDNiNGNiZDZmICMgdjMKKyAgICAg
ICAgaWY6IHN0ZXBzLmNoYW5nZWQub3V0cHV0cy5idWlsZCA9PSAndHJ1ZScKKyAgICAgIC0gbmFt
ZTogQnVpbGQKKyAgICAgICAgaWY6IHN0ZXBzLmNoYW5nZWQub3V0cHV0cy5idWlsZCA9PSAndHJ1
ZScKKyAgICAgICAgdXNlczogZG9ja2VyL2J1aWxkLXB1c2gtYWN0aW9uQDEwZTkwZTM2NDVlYWUz
NGYxZTYwZWViMDA1YmEzYTNkMzNmMTc4ZTggIyB2NgorICAgICAgICB3aXRoOgorICAgICAgICAg
IGNvbnRleHQ6ICR7eyBydW5uZXIudGVtcCB9fS9hZ2VudC1pbWFnZQorICAgICAgICAgIHBsYXRm
b3JtczogbGludXgvJHt7IG1hdHJpeC5hcmNoIH19CisgICAgICAgICAgcHJvdmVuYW5jZTogZmFs
c2UKKyAgICAgICAgICBvdXRwdXRzOiB0eXBlPWNhY2hlb25seQorCiAgIG1lcmdlLWdyb3VwLWhl
YWQ6CiAgICAgbmFtZTogTWVyZ2UgZ3JvdXAgaG9sZHMgdGhlIFBSJ3MgaGVhZAogICAgIGlmOiAk
e3sgZ2l0aHViLmV2ZW50X25hbWUgPT0gJ21lcmdlX2dyb3VwJyB9fQpAQCAtMjI5LDcgKzI4Myw3
IEBAIGpvYnM6CiAgIGNpOgogICAgIG5hbWU6IENJCiAgICAgaWY6ICR7eyBhbHdheXMoKSB9fQot
ICAgIG5lZWRzOiBbcG9ydGFibGUsIHRlc3RzLCBwb3N0Z3JlcywgYWdlbnQtaW1hZ2UsIG1lcmdl
LWdyb3VwLWhlYWRdCisgICAgbmVlZHM6IFtwb3J0YWJsZSwgdGVzdHMsIHBvc3RncmVzLCBhZ2Vu
dC1pbWFnZSwgYWdlbnQtaW1hZ2UtaG9zdCwgbWVyZ2UtZ3JvdXAtaGVhZF0KICAgICBydW5zLW9u
OiB1YnVudHUtMjQuMDQKICAgICB0aW1lb3V0LW1pbnV0ZXM6IDUKICAgICBzdGVwczoKLS0gCjIu
NTMuMAoKCkZyb20gZDAwMzczZWRlNGU5OGVkNDdmNjdjNWZkMzcyMjhmYWUwNDAzMTk3YSBNb24g
U2VwIDE3IDAwOjAwOjAwIDIwMDEKRnJvbTogQ2hhcmxlcyBQYW4gPDMwMjQ1MDcwK2NoYXJsZXNs
cGFuQHVzZXJzLm5vcmVwbHkuZ2l0aHViLmNvbT4KRGF0ZTogV2VkLCA5IERlYyAyMDI2IDAyOjE2
OjEzICswMDAwClN1YmplY3Q6IFtQQVRDSCAyLzJdIGNpKGFnZW50LWltYWdlKTogcHVibGlzaCB0
aGUgY2hlY2tlZCBob3N0IGltYWdlcyB0bwogZ2hjci5pbyBmcm9tIGEgZGlzcGF0Y2ggb24gbWFp
bgoKQ28tYXV0aG9yZWQtYnk6IHZlc3Bpbi1hZ2VudFtib3RdIDwzMzk4NzAwODkrdmVzcGluLWFn
ZW50W2JvdF1AdXNlcnMubm9yZXBseS5naXRodWIuY29tPgpDby1BdXRob3JlZC1CeTogQ2xhdWRl
IE9wdXMgNS41IDxub3JlcGx5QGFudGhyb3BpYy5jb20+Ci0tLQogLmdpdGh1Yi93b3JrZmxvd3Mv
Y2kueW1sIHwgNzIgKysrKysrKysrKysrKysrKysrKysrKysrKysrKysrKysrKysrKystLQogMSBm
aWxlIGNoYW5nZWQsIDcwIGluc2VydGlvbnMoKyksIDIgZGVsZXRpb25zKC0pCgpkaWZmIC0tZ2l0
IGEvLmdpdGh1Yi93b3JrZmxvd3MvY2kueW1sIGIvLmdpdGh1Yi93b3JrZmxvd3MvY2kueW1sCmlu
ZGV4IDhhM2E2ZGQwZDkuLjFiNTM1OWI3MjIgMTAwNjQ0Ci0tLSBhLy5naXRodWIvd29ya2Zsb3dz
L2NpLnltbAorKysgYi8uZ2l0aHViL3dvcmtmbG93cy9jaS55bWwKQEAgLTIzNywxMCArMjM3LDE0
IEBAIGpvYnM6CiAgICAgICAtIHVzZXM6IC4vLmdpdGh1Yi9hY3Rpb25zL3NldHVwCiAgICAgICAg
IGlmOiBzdGVwcy5jaGFuZ2VkLm91dHB1dHMuYnVpbGQgPT0gJ3RydWUnCiAgICAgICAtIG5hbWU6
IFN0YWdlIHRoZSBidWlsZCBjb250ZXh0CisgICAgICAgIGlkOiBzdGFnZQogICAgICAgICBpZjog
c3RlcHMuY2hhbmdlZC5vdXRwdXRzLmJ1aWxkID09ICd0cnVlJwogICAgICAgICBydW46IHwKICAg
ICAgICAgICBwbnBtIC0tZmlsdGVyIEByZXBvL2FnZW50LXJ1bm5lciBidWlsZAogICAgICAgICAg
IHBucG0gLS1zaWxlbnQgLS1maWx0ZXIgQHJlcG8vd2ViIGFnZW50LWltYWdlIC0taG9zdCAiJFJV
Tk5FUl9URU1QL2FnZW50LWltYWdlIgorICAgICAgICAgIGVjaG8gImltYWdlPWFnZW50LWltYWdl
LWhvc3Q6JEFSQ0giID4+ICIkR0lUSFVCX09VVFBVVCIKKyAgICAgICAgZW52OgorICAgICAgICAg
IEFSQ0g6ICR7eyBtYXRyaXguYXJjaCB9fQogICAgICAgLSB1c2VzOiBkb2NrZXIvc2V0dXAtYnVp
bGR4LWFjdGlvbkA4ZDI3NTBjNjhhNDI0MjJjMTRlODQ3ZmU2YzhhYzA0MDNiNGNiZDZmICMgdjMK
ICAgICAgICAgaWY6IHN0ZXBzLmNoYW5nZWQub3V0cHV0cy5idWlsZCA9PSAndHJ1ZScKICAgICAg
IC0gbmFtZTogQnVpbGQKQEAgLTI1MCw3ICsyNTQsNzEgQEAgam9iczoKICAgICAgICAgICBjb250
ZXh0OiAke3sgcnVubmVyLnRlbXAgfX0vYWdlbnQtaW1hZ2UKICAgICAgICAgICBwbGF0Zm9ybXM6
IGxpbnV4LyR7eyBtYXRyaXguYXJjaCB9fQogICAgICAgICAgIHByb3ZlbmFuY2U6IGZhbHNlCi0g
ICAgICAgICAgb3V0cHV0czogdHlwZT1jYWNoZW9ubHkKKyAgICAgICAgICB0YWdzOiAke3sgc3Rl
cHMuc3RhZ2Uub3V0cHV0cy5pbWFnZSB9fQorICAgICAgICAgIGxvYWQ6IHRydWUKKyAgICAgIC0g
bmFtZTogU2F2ZSB0aGUgaW1hZ2UgZm9yIHRoZSBwdWJsaXNoIGpvYgorICAgICAgICBpZjogc3Rl
cHMuY2hhbmdlZC5vdXRwdXRzLmJ1aWxkID09ICd0cnVlJyAmJiBnaXRodWIuZXZlbnRfbmFtZSA9
PSAnd29ya2Zsb3dfZGlzcGF0Y2gnICYmIGdpdGh1Yi5yZWYgPT0gJ3JlZnMvaGVhZHMvbWFpbicK
KyAgICAgICAgcnVuOiBkb2NrZXIgc2F2ZSAtLW91dHB1dCAiJFJVTk5FUl9URU1QL2FnZW50LWlt
YWdlLWhvc3QtJEFSQ0gudGFyIiAiJElNQUdFIgorICAgICAgICBlbnY6CisgICAgICAgICAgSU1B
R0U6ICR7eyBzdGVwcy5zdGFnZS5vdXRwdXRzLmltYWdlIH19CisgICAgICAgICAgQVJDSDogJHt7
IG1hdHJpeC5hcmNoIH19CisgICAgICAtIHVzZXM6IGFjdGlvbnMvdXBsb2FkLWFydGlmYWN0QDMz
MGEwMWM0OTBhY2ExNTE2MDRiOGNmNjM5YWRjNzZkNDhmNmM1ZDQgIyB2NQorICAgICAgICBpZjog
c3RlcHMuY2hhbmdlZC5vdXRwdXRzLmJ1aWxkID09ICd0cnVlJyAmJiBnaXRodWIuZXZlbnRfbmFt
ZSA9PSAnd29ya2Zsb3dfZGlzcGF0Y2gnICYmIGdpdGh1Yi5yZWYgPT0gJ3JlZnMvaGVhZHMvbWFp
bicKKyAgICAgICAgd2l0aDoKKyAgICAgICAgICBuYW1lOiBhZ2VudC1pbWFnZS1ob3N0LSR7eyBt
YXRyaXguYXJjaCB9fQorICAgICAgICAgIHBhdGg6ICR7eyBydW5uZXIudGVtcCB9fS9hZ2VudC1p
bWFnZS1ob3N0LSR7eyBtYXRyaXguYXJjaCB9fS50YXIKKyAgICAgICAgICBjb21wcmVzc2lvbi1s
ZXZlbDogMQorICAgICAgICAgIHJldGVudGlvbi1kYXlzOiAxCisgICAgICAgICAgaWYtbm8tZmls
ZXMtZm91bmQ6IGVycm9yCisKKyAgYWdlbnQtaW1hZ2UtaG9zdC1wdWJsaXNoOgorICAgIG5hbWU6
IFB1Ymxpc2ggdGhlIGhvc3QgYWdlbnQgaW1hZ2UKKyAgICBpZjogJHt7IGdpdGh1Yi5ldmVudF9u
YW1lID09ICd3b3JrZmxvd19kaXNwYXRjaCcgJiYgZ2l0aHViLnJlZiA9PSAncmVmcy9oZWFkcy9t
YWluJyB9fQorICAgIG5lZWRzOiBbYWdlbnQtaW1hZ2UtaG9zdF0KKyAgICBydW5zLW9uOiB1YnVu
dHUtMjQuMDQKKyAgICB0aW1lb3V0LW1pbnV0ZXM6IDMwCisgICAgcGVybWlzc2lvbnM6CisgICAg
ICBjb250ZW50czogcmVhZAorICAgICAgcGFja2FnZXM6IHdyaXRlCisgICAgc3RlcHM6CisgICAg
ICAtIHVzZXM6IGFjdGlvbnMvY2hlY2tvdXRAZDIzNDQxYTQ4ZTUxNmI2YzM0YWVhNGZhNDE1NTFh
MzBlMzBhZjgwMyAjIHY2CisgICAgICAtIHVzZXM6IGFjdGlvbnMvZG93bmxvYWQtYXJ0aWZhY3RA
NjM0ZjkzY2IyOTE2ZTNmZGZmNjc4ODU1MWI5OWIwNjJkMDMzNWNlMCAjIHY1CisgICAgICAgIHdp
dGg6CisgICAgICAgICAgcGF0dGVybjogYWdlbnQtaW1hZ2UtaG9zdC0qCisgICAgICAgICAgcGF0
aDogJHt7IHJ1bm5lci50ZW1wIH19L2ltYWdlcworICAgICAgICAgIG1lcmdlLW11bHRpcGxlOiB0
cnVlCisgICAgICAtIG5hbWU6IExvZyBpbiB0byBnaGNyLmlvCisgICAgICAgIHJ1bjogZG9ja2Vy
IGxvZ2luIGdoY3IuaW8gLS11c2VybmFtZSAiJEFDVE9SIiAtLXBhc3N3b3JkLXN0ZGluIDw8PCAi
JFRPS0VOIgorICAgICAgICBlbnY6CisgICAgICAgICAgQUNUT1I6ICR7eyBnaXRodWIuYWN0b3Ig
fX0KKyAgICAgICAgICBUT0tFTjogJHt7IGdpdGh1Yi50b2tlbiB9fQorICAgICAgLSBuYW1lOiBQ
dXNoIGVhY2ggYXJjaGl0ZWN0dXJlIGFuZCBqb2luIHRoZW0gdW5kZXIgb25lIG1hbmlmZXN0Cisg
ICAgICAgIGlkOiBwdWJsaXNoCisgICAgICAgIHJ1bjogfAorICAgICAgICAgIHJlcG9zaXRvcnk9
ImdoY3IuaW8vJHtPV05FUiwsfS9hZ2VudC1pbWFnZSIKKyAgICAgICAgICBmb3IgYXJjaCBpbiBh
bWQ2NCBhcm02NDsgZG8KKyAgICAgICAgICAgIGRvY2tlciBsb2FkIC0taW5wdXQgIiRSVU5ORVJf
VEVNUC9pbWFnZXMvYWdlbnQtaW1hZ2UtaG9zdC0kYXJjaC50YXIiCisgICAgICAgICAgICBkb2Nr
ZXIgdGFnICJhZ2VudC1pbWFnZS1ob3N0OiRhcmNoIiAiJHJlcG9zaXRvcnk6JEdJVEhVQl9TSEEt
JGFyY2giCisgICAgICAgICAgICBkb2NrZXIgcHVzaCAiJHJlcG9zaXRvcnk6JEdJVEhVQl9TSEEt
JGFyY2giCisgICAgICAgICAgZG9uZQorICAgICAgICAgIGRvY2tlciBidWlsZHggaW1hZ2V0b29s
cyBjcmVhdGUgLS10YWcgIiRyZXBvc2l0b3J5OiRHSVRIVUJfU0hBIiAiJHJlcG9zaXRvcnk6JEdJ
VEhVQl9TSEEtYW1kNjQiICIkcmVwb3NpdG9yeTokR0lUSFVCX1NIQS1hcm02NCIKKyAgICAgICAg
ICBkaWdlc3Q9JChkb2NrZXIgYnVpbGR4IGltYWdldG9vbHMgaW5zcGVjdCAiJHJlcG9zaXRvcnk6
JEdJVEhVQl9TSEEiIC0tZm9ybWF0ICd7e2pzb24gLk1hbmlmZXN0fX0nIHwganEgLXIgLmRpZ2Vz
dCkKKyAgICAgICAgICBbWyAiJGRpZ2VzdCIgPX4gXnNoYTI1NjpbMC05YS1mXXs2NH0kIF1dCisg
ICAgICAgICAgZWNobyAiaW1hZ2U9JHJlcG9zaXRvcnlAJGRpZ2VzdCIgPj4gIiRHSVRIVUJfT1VU
UFVUIgorICAgICAgICBlbnY6CisgICAgICAgICAgT1dORVI6ICR7eyBnaXRodWIucmVwb3NpdG9y
eV9vd25lciB9fQorICAgICAgLSBuYW1lOiBXcml0ZSB0aGUgaG9zdC1pbWFnZS5qc29uIHBpbgor
ICAgICAgICBydW46IHwKKyAgICAgICAgICBzb3VyY2VzPSQoY2F0IGFwcHMvd2ViL2FnZW50LWlt
YWdlL2hvc3QuRG9ja2VyZmlsZSBhcHBzL3dlYi9hZ2VudC1pbWFnZS9wcm92aXNpb24uc2ggYXBw
cy93ZWIvYWdlbnQtaW1hZ2UvdG11eC5jb25mIHwgc2hhMjU2c3VtIHwgY3V0IC1kICcgJyAtZiAx
KQorICAgICAgICAgIHsKKyAgICAgICAgICAgIGVjaG8gIlBpbiBcYGFwcHMvd2ViL2FnZW50LWlt
YWdlL2hvc3QtaW1hZ2UuanNvblxgIGF0ICRHSVRIVUJfU0hBOiIKKyAgICAgICAgICAgIGVjaG8K
KyAgICAgICAgICAgIGVjaG8gJ2BgYGpzb24nCisgICAgICAgICAgICBqcSAtbiAtLWFyZyBpbWFn
ZSAiJElNQUdFIiAtLWFyZyBzb3VyY2VzICIkc291cmNlcyIgJ3tpbWFnZTogJGltYWdlLCBzb3Vy
Y2VzOiAkc291cmNlc30nCisgICAgICAgICAgICBlY2hvICdgYGAnCisgICAgICAgICAgfSA+PiAi
JEdJVEhVQl9TVEVQX1NVTU1BUlkiCisgICAgICAgIGVudjoKKyAgICAgICAgICBJTUFHRTogJHt7
IHN0ZXBzLnB1Ymxpc2gub3V0cHV0cy5pbWFnZSB9fQogCiAgIG1lcmdlLWdyb3VwLWhlYWQ6CiAg
ICAgbmFtZTogTWVyZ2UgZ3JvdXAgaG9sZHMgdGhlIFBSJ3MgaGVhZApAQCAtMjgzLDcgKzM1MSw3
IEBAIGpvYnM6CiAgIGNpOgogICAgIG5hbWU6IENJCiAgICAgaWY6ICR7eyBhbHdheXMoKSB9fQot
ICAgIG5lZWRzOiBbcG9ydGFibGUsIHRlc3RzLCBwb3N0Z3JlcywgYWdlbnQtaW1hZ2UsIGFnZW50
LWltYWdlLWhvc3QsIG1lcmdlLWdyb3VwLWhlYWRdCisgICAgbmVlZHM6IFtwb3J0YWJsZSwgdGVz
dHMsIHBvc3RncmVzLCBhZ2VudC1pbWFnZSwgYWdlbnQtaW1hZ2UtaG9zdCwgYWdlbnQtaW1hZ2Ut
aG9zdC1wdWJsaXNoLCBtZXJnZS1ncm91cC1oZWFkXQogICAgIHJ1bnMtb246IHVidW50dS0yNC4w
NAogICAgIHRpbWVvdXQtbWludXRlczogNQogICAgIHN0ZXBzOgotLSAKMi41My4wCgo=
PATCH_0
}

patch_1() {
  base64 --decode <<'PATCH_1'
RnJvbSA5YTIxMGNkZTUwNTA0MjVhZDA2ZDFlM2QwYTJiZjNlMmVjMTcwMDMyIE1vbiBTZXAgMTcg
MDA6MDA6MDAgMjAwMQpGcm9tOiBDaGFybGVzIFBhbiA8MzAyNDUwNzArY2hhcmxlc2xwYW5AdXNl
cnMubm9yZXBseS5naXRodWIuY29tPgpEYXRlOiBXZWQsIDkgRGVjIDIwMjYgMDI6MTY6MTMgKzAw
MDAKU3ViamVjdDogW1BBVENIXSBjaTogcnVuIGV2ZXJ5IGFnZW50IHRvb2wgaW4gZWFjaCBob3N0
IGltYWdlIGJlZm9yZSBpdCBzaGlwcwoKQ28tYXV0aG9yZWQtYnk6IHZlc3Bpbi1hZ2VudFtib3Rd
IDwzMzk4NzAwODkrdmVzcGluLWFnZW50W2JvdF1AdXNlcnMubm9yZXBseS5naXRodWIuY29tPgpD
by1BdXRob3JlZC1CeTogQ2xhdWRlIE9wdXMgNS41IDxub3JlcGx5QGFudGhyb3BpYy5jb20+Ci0t
LQogLmdpdGh1Yi93b3JrZmxvd3MvY2kueW1sIHwgNSArKysrKwogMSBmaWxlIGNoYW5nZWQsIDUg
aW5zZXJ0aW9ucygrKQoKZGlmZiAtLWdpdCBhLy5naXRodWIvd29ya2Zsb3dzL2NpLnltbCBiLy5n
aXRodWIvd29ya2Zsb3dzL2NpLnltbAppbmRleCAxYjUzNTliNzIyLi5mYWNjOTZhYzg4IDEwMDY0
NAotLS0gYS8uZ2l0aHViL3dvcmtmbG93cy9jaS55bWwKKysrIGIvLmdpdGh1Yi93b3JrZmxvd3Mv
Y2kueW1sCkBAIC0yNTYsNiArMjU2LDExIEBAIGpvYnM6CiAgICAgICAgICAgcHJvdmVuYW5jZTog
ZmFsc2UKICAgICAgICAgICB0YWdzOiAke3sgc3RlcHMuc3RhZ2Uub3V0cHV0cy5pbWFnZSB9fQog
ICAgICAgICAgIGxvYWQ6IHRydWUKKyAgICAgIC0gbmFtZTogUnVuIGV2ZXJ5IGFnZW50IHRvb2wg
aW4gdGhlIGltYWdlCisgICAgICAgIGlmOiBzdGVwcy5jaGFuZ2VkLm91dHB1dHMuYnVpbGQgPT0g
J3RydWUnCisgICAgICAgIHJ1bjogZG9ja2VyIHJ1biAtLXJtIC0tcHJpdmlsZWdlZCAtLXZvbHVt
ZSAvd29ya3NwYWNlIC0tdm9sdW1lICIkUFdEL2FwcHMvd2ViL2FnZW50LWltYWdlL2NoZWNrLXRv
b2xzLnNoOi90bXAvY2hlY2stdG9vbHMuc2g6cm8iICIkSU1BR0UiIGJhc2ggL3RtcC9jaGVjay10
b29scy5zaAorICAgICAgICBlbnY6CisgICAgICAgICAgSU1BR0U6ICR7eyBzdGVwcy5zdGFnZS5v
dXRwdXRzLmltYWdlIH19CiAgICAgICAtIG5hbWU6IFNhdmUgdGhlIGltYWdlIGZvciB0aGUgcHVi
bGlzaCBqb2IKICAgICAgICAgaWY6IHN0ZXBzLmNoYW5nZWQub3V0cHV0cy5idWlsZCA9PSAndHJ1
ZScgJiYgZ2l0aHViLmV2ZW50X25hbWUgPT0gJ3dvcmtmbG93X2Rpc3BhdGNoJyAmJiBnaXRodWIu
cmVmID09ICdyZWZzL2hlYWRzL21haW4nCiAgICAgICAgIHJ1bjogZG9ja2VyIHNhdmUgLS1vdXRw
dXQgIiRSVU5ORVJfVEVNUC9hZ2VudC1pbWFnZS1ob3N0LSRBUkNILnRhciIgIiRJTUFHRSIKLS0g
CjIuNTMuMAoK
PATCH_1
}

die() {
  echo "push-host-only-ci: $*" >&2
  exit 1
}

quiet_git() {
  git -c core.hooksPath=/dev/null -c advice.detachedHead=false "$@"
}

work=""
cleanup() {
  if [ -n "$work" ]; then
    quiet_git worktree remove --force "$work" > /dev/null 2>&1 || true
  fi
  git for-each-ref --format='%(refname)' "$REF_SPACE/" | while read -r ref; do git update-ref -d "$ref"; done
}
trap cleanup EXIT

git rev-parse --show-toplevel > /dev/null 2>&1 || die "run this inside a clone of ReviewStage/vespin"
url=$(git remote get-url "$REMOTE") || die "no remote named $REMOTE"
[[ "$url" =~ $REPOSITORY_PATTERN ]] || die "$REMOTE is $url, not ReviewStage/vespin"
count=${#BRANCHES[@]}

echo "Checking ${count} branches on $REMOTE ($url)"
for i in $(seq 0 $((count - 1))); do
  quiet_git fetch --quiet --no-tags "$REMOTE" "+refs/heads/${BRANCHES[$i]}:$REF_SPACE/$i" \
    || die "${BRANCHES[$i]} is not on $REMOTE"
  head=$(git rev-parse "$REF_SPACE/$i")
  [ "$head" = "${OLD_HEADS[$i]}" ] \
    || die "${BRANCHES[$i]} is at $head on $REMOTE, not the pinned ${OLD_HEADS[$i]}: someone pushed since this script was written; ask for a new one"
  echo "  ${BRANCHES[$i]} at $head, as pinned"
  if [ "$i" -gt 0 ]; then
    git merge-base --is-ancestor "${OLD_HEADS[$((i - 1))]}" "$head" \
      || die "${BRANCHES[$i]} does not stand on ${BRANCHES[$((i - 1))]}"
  fi
done

for i in $(seq 0 $((count - 1))); do
  actual=$("patch_$i" | shasum -a 256 | cut -d ' ' -f 1)
  [ "$actual" = "${PATCH_SHA256[$i]}" ] || die "patch $i is damaged: sha256 $actual"
done

work=$(mktemp -d "${TMPDIR:-/tmp}/push-host-only-ci.XXXXXX")
rmdir "$work"
quiet_git worktree add --quiet --detach "$work" "${OLD_HEADS[0]}"

new_heads=()
for i in $(seq 0 $((count - 1))); do
  if [ "$i" -gt 0 ]; then
    quiet_git -C "$work" checkout --quiet --detach "${OLD_HEADS[$i]}"
    quiet_git -C "$work" rebase --quiet --onto "${new_heads[$((i - 1))]}" "${OLD_HEADS[$((i - 1))]}" \
      || die "${BRANCHES[$i]} did not rebase cleanly; nothing was pushed"
  fi
  "patch_$i" | quiet_git -C "$work" am --quiet \
    || die "the ci.yml commit for ${BRANCHES[$i]} did not apply; nothing was pushed"
  new_heads+=("$(git -C "$work" rev-parse HEAD)")
  tree=$(git -C "$work" rev-parse 'HEAD^{tree}')
  [ "$tree" = "${NEW_TREES[$i]}" ] \
    || die "${BRANCHES[$i]} came out as tree $tree, not the expected ${NEW_TREES[$i]}; nothing was pushed"
  changed=$(git diff --name-only "${OLD_HEADS[$i]}" "${new_heads[$i]}")
  [ "$changed" = "$CI_FILE" ] \
    || die "${BRANCHES[$i]} would change more than $CI_FILE: $changed; nothing was pushed"
done

echo
for i in $(seq 0 $((count - 1))); do
  echo "== ${BRANCHES[$i]}: ${OLD_HEADS[$i]:0:10} -> ${new_heads[$i]:0:10}"
  if [ "$i" -eq 0 ]; then
    git log --format='   %h %s' "${OLD_HEADS[0]}..${new_heads[0]}"
  else
    git log --format='   %h %s' "${new_heads[$((i - 1))]}..${new_heads[$i]}"
  fi
done
echo
echo "== What changes in $CI_FILE, bottom branch to top:"
git --no-pager diff "${OLD_HEADS[$((count - 1))]}" "${new_heads[$((count - 1))]}" -- "$CI_FILE"
echo
echo "Every branch above changes only $CI_FILE, and each tree matches the one pinned in this script."
printf 'Push these %s branches to %s? [y/N] ' "$count" "$REMOTE"
read -r answer || answer=""
[[ "$answer" =~ ^[Yy]$ ]] || die "nothing pushed"

leases=()
refspecs=()
for i in $(seq 0 $((count - 1))); do
  leases+=("--force-with-lease=refs/heads/${BRANCHES[$i]}:${OLD_HEADS[$i]}")
  refspecs+=("${new_heads[$i]}:refs/heads/${BRANCHES[$i]}")
done
quiet_git push --atomic --no-verify "${leases[@]}" "$REMOTE" "${refspecs[@]}" \
  || die "the push was refused; nothing moved (it is atomic)"

echo
echo "Pushed:"
for i in $(seq 0 $((count - 1))); do
  echo "  ${BRANCHES[$i]} ${new_heads[$i]}"
done
echo
echo "Next:"
echo "  1. CI reruns on both pull requests: #13774 (P1) and #13775 (P2b). On each, the \"Agent image (host, amd64)\" and"
echo "     \"Agent image (host, arm64)\" jobs build the host image, and on #13775 they also run every agent tool in it."
echo "     \"Publish the host agent image\" shows as skipped on a pull request; that is expected."
echo "  2. The host image is published only from main: once both pull requests have merged, and only after Charles approves"
echo "     the publish, run"
echo "       gh workflow run CI --repo ReviewStage/vespin --ref main"
echo "     then open that run's summary: its \"Publish the host agent image\" job prints the new host-image.json pin."
