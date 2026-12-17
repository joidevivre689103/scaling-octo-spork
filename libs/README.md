# libs/ — outside libraries kept on our own site

Copied here on 2026-12-17 so the CMS and the admin tools no longer load code from cdnjs or jsdelivr. If one of
those sites were tampered with, its code would run inside an admin session. Each file is the published npm
package file for that exact version (the same files the CDNs serve), unchanged except that a trailing
`//# sourceMappingURL=` comment was removed from `quill.min.js` and `bundle.min.js` (the `.map` files aren't kept).

**Why `libs/`, not `vendor/`:** `_config.yml` leaves any `vendor` folder out of the built site (a Jekyll
default), so files there are never served. Renamed 2026-12-17 after the first copy went live as "Page not found".
This README isn't served either (`README.md` is excluded); it lives in the repo only.

**Rules**
- A path never changes once published: a new version goes in a new folder (`libs/<lib>/<version>/`).
- Every page that loads one of these files carries its `integrity` hash and `crossorigin="anonymous"`, so the
  browser refuses a file that has been changed. If you replace a file, its hash on those pages must change too.
- The pdf.js worker can't carry a hash (pdf.js loads it itself); it is pinned by its versioned path.

| File | Library | Version | Licence | Used by | Integrity (sha384) |
|---|---|---|---|---|---|
| `quill/1.3.7/quill.min.js` | Quill | 1.3.7 | BSD-3-Clause | CMS editor (cms.html) | `sha384-QIYxJ+wk0NZtq6wDPg+T/nPeTEiIL1e9fd4B2ixPlG/AxPvbWGcoZ0jMcgZQRlnG` |
| `quill/1.3.7/quill.snow.css` | Quill (Snow theme) | 1.3.7 | BSD-3-Clause | CMS editor (cms.html) | `sha384-cPa8kzsYWhqpAfWOLWYIw3V0BhPi/m3lrd8tBTPxr2NrYCHRVZ7xy1cEoRGOM/03` |
| `mammoth/1.6.0/mammoth.browser.min.js` | mammoth | 1.6.0 | BSD-2-Clause | Word import (cms.html, author-cms.html) | `sha384-nFoSjZIoH3CCp8W639jJyQkuPHinJ2NHe7on1xvlUA7SuGfJAfvMldrsoAVm6ECz` |
| `pdfjs/3.11.174/pdf.min.js` | pdf.js (pdfjs-dist) | 3.11.174 | Apache-2.0 | PDF import (cms.html) | `sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e` |
| `pdfjs/3.11.174/pdf.worker.min.js` | pdf.js worker | 3.11.174 | Apache-2.0 | PDF import (cms.html), set as workerSrc | `sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2` |
| `source-map/0.7.3/source-map.js` | source-map | 0.7.3 | BSD-3-Clause | JS compressor (admin) | `sha384-mgj5KcIGm+KXfveCl0wqWL37tfSqTp3kRJ9w+0Ciz52vCYay67AuFyqxvlEM9Kh3` |
| `terser/5.51.4/bundle.min.js` | terser | 5.51.4 | BSD-2-Clause | JS compressor (admin); was unpinned (latest) on jsdelivr | `sha384-BCa53CsJ6ZSqRaMhMPpneO5xsKp19FVbSkG4hXougaMaHzQ84MjRpACiZRGRgpmf` |
| `xlsx/0.18.5/xlsx.full.min.js` | SheetJS (xlsx) | 0.18.5 | Apache-2.0 | Back-test spreadsheet export (backsim.html) | `sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw` |

Each folder has the library's LICENSE file.

Recompute a hash: `openssl dgst -sha384 -binary FILE | openssl base64 -A` (prefix `sha384-`).
