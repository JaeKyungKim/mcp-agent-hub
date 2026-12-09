#!/usr/bin/env bash
# 실험용 자체 CA + 서버 인증서(127.0.0.1 · localhost) — test/auth-client/results/tls/ 에 만든다(gitignore). 30일.
# 운영 인증서가 아니다(허브용은 scripts/make-hub-tls.ts — docs/DESIGN-hub-auth.md 4-6).
set -euo pipefail
D="$(cd "$(dirname "$0")" && pwd)/results/tls"
mkdir -p "$D" && cd "$D"
printf '[req]\ndistinguished_name = dn\nprompt = no\nx509_extensions = v3_ca\n[dn]\nCN = mcphub-exp-ca\n[v3_ca]\nbasicConstraints = critical,CA:TRUE\nkeyUsage = critical,keyCertSign,cRLSign\nsubjectKeyIdentifier = hash\n' > ca.cnf
printf '[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = mcphub-exp\n[ext]\nbasicConstraints = CA:FALSE\nkeyUsage = critical,digitalSignature,keyEncipherment\nextendedKeyUsage = serverAuth\nsubjectAltName = IP:127.0.0.1,DNS:localhost\nauthorityKeyIdentifier = keyid\n' > srv.cnf
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout ca.key -out ca.pem -days 30 -config ca.cnf
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout srv.key -out srv.csr -config srv.cnf
openssl x509 -req -in srv.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out srv.pem -days 30 -extfile srv.cnf -extensions ext
openssl verify -CAfile ca.pem srv.pem
