## OSV-Scanner v2.7.1, base c85eb2860c (origin/main)

Command: `osv-scanner scan source --recursive --config osv-scanner.toml --format json .` (same as `.github/workflows/vulnerability-scan.yml`).

Findings: 64. With CVSS 7.0 or more: 10.

| CVSS | Ecosystem | Package | Advisories | Lockfile |
| --- | --- | --- | --- | --- |
| 9.2 | npm | cross-spawn@7.0.6 | GHSA-ghv9-86vm-4v8m | scripts/e2e/package-lock.json |
| 9.1 | npm | vite@8.3.5 | GHSA-p4f5-76q4-ffq7 | bun.lock |
| 8.7 | npm | parse5@7.3.0 | GHSA-wp8c-jm64-5g84 | bun.lock |
| 8.7 | npm | parse5@8.0.1 | GHSA-wp8c-jm64-5g84 | bun.lock |
| 8.3 | npm | cross-spawn@7.0.6 | GHSA-m6qr-m48x-3xhh | scripts/e2e/package-lock.json |
| 8.2 | npm | http-cache-semantics@4.2.0 | GHSA-f27v-pv5m-c5g6 | bun.lock |
| 8.1 | npm | es-toolkit@1.52.0 | GHSA-mc5p-3gj7-h877 | bun.lock |
| 8.1 | npm | cross-spawn@7.0.6 | GHSA-w3gc-668g-rf8f | scripts/e2e/package-lock.json |
| 7.5 | npm | domutils@3.2.2 | GHSA-42h4-gpjh-8xhf | bun.lock |
| 7.5 | npm | domutils@3.2.2 | GHSA-67qx-9g9r-35qr | bun.lock |
