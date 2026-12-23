# Private corpus validation — sanitized results

Date: 2026-12-22. Original images remain private and unchanged. Sample IDs refer to the private local manifest. No motherboard boot validation or independent reference-tool comparison was performed. A PASS from parsing is not flash readiness.

| Sample | Bytes | Observed structure | ME version | Input unchanged |
| --- | ---: | --- | --- | --- |
| sample-00 | 8388608 | Full SPI image (has flash descriptor) | 11.8.50.3399 | True |
| sample-01 | 131072 | Unknown / raw binary | — | True |
| sample-03 | 8388608 | AMD firmware candidate (validated directory checksum) | — | True |
| sample-12 | 33555200 | Full SPI image (has flash descriptor) | 16.1.25.1885 | True |
| sample-20 | 16777216 | AMD firmware candidate (validated directory checksum) | — | True |
| sample-24 | 8388608 | AMD firmware candidate (validated directory checksum) | — | True |
| sample-25 | 16777216 | AMD firmware candidate (validated directory checksum) | — | True |
| sample-29 | 33554432 | Full SPI image (has flash descriptor) | 19.0.5.1966 | True |
| sample-30 | 8388608 | Full SPI image (has flash descriptor) | 8.0.12.1498 | True |
| sample-31 | 4194304 | BIOS/UEFI image (no descriptor) | — | True |
| sample-37 | 16777216 | Full SPI image (has flash descriptor) | 8.1.20.1336 | True |
| sample-38 | 196608 | Unknown / raw binary | — | True |
| sample-40 | 38928384 | BIOS/UEFI image (no descriptor) | — | True |
| sample-41 | 16777216 | Full SPI image (has flash descriptor) | 12.0.40.1433 | True |
| sample-43 | 16777216 | Full SPI image (has flash descriptor) | 11.8.93.4323 | True |
| sample-47 | 16777216 | Full SPI image (has flash descriptor) | 11.8.93.4323 | True |
| sample-55 | 33554432 | AMD firmware candidate (validated directory checksum) | — | True |
| sample-61 | 33554432 | AMD firmware candidate (validated directory checksum) | — | True |
| sample-62 | 33554432 | AMD firmware candidate (validated directory checksum) | — | True |
| sample-68 | 33554432 | Full SPI image (has flash descriptor) | 16.1.25.1932 | True |
| sample-69 | 33554432 | Full SPI image (has flash descriptor) | 16.1.25.1932 | True |
| sample-70 | 33554432 | Unknown / raw binary | — | True |
| sample-71 | 33554432 | Full SPI image (has flash descriptor) | 16.1.25.1932 | True |
| sample-76 | 26668568 | Unknown / raw binary | — | True |

24 candidates processed; zero parser exceptions; 24/24 input hashes unchanged. Seven candidates now expose AMD PSP/BIOS directory diagnostics with bounded tables and Fletcher-32 validation. Raw entry addresses remain unresolved rather than guessed. Four payloads remain unknown/raw, including the unidentified X1 candidate. Their generation/SKU is not inferred from filenames.

Blocked archives: HP EliteDesk 705 G5 and ThinkPad T14 Gen 5 require archive passphrases. No password guessing or decryption bypass was attempted. Remaining named archives not yet materialized include WARRIORS and Willow2. Actual Windows validation, Chromium UI validation and motherboard boot tests remain pending.
