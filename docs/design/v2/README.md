# NostrFace v2 Design Exports (Stitch)

Redesign in **Archive Dashboard × Terminal Identity** (C+A direction) with full **Light & Dark** themes.

- Stitch Project: `projects/3750911581138476134`
- Generated via `stitch` CLI (`v0.12.2`, model `GEMINI_3_8_FLASH`)

| Screen | Theme | Stitch Screen ID | Local Preview | Local HTML |
|---|---|---|---|---|
| Discover | Dark | `d0587609f63b46a79c551404ea25b9ad` | [discover.jpg](discover.jpg) | [discover.html](discover.html) |
| Discover | Light | `186206c7f9684f08999f04dedfc044ad` | [discover-light.jpg](discover-light.jpg) | [discover-light.html](discover-light.html) |
| Search | Dark | `c2b7a055ca9f46a6b8727e7221726dce` | [search.jpg](search.jpg) | [search.html](search.html) |
| Model Detail | Dark | `789a105637404fec8b6b252a5ebc6865` | [detail.jpg](detail.jpg) | [detail.html](detail.html) |
| Model Detail | Light | `9bdbc0d47bdf44e08500dea0ace0d84f` | [detail-light.jpg](detail-light.jpg) | [detail-light.html](detail-light.html) |
| Swarm | Dark | `2d4116d962044ea0903467b26a4e5bee` | [swarm.jpg](swarm.jpg) | [swarm.html](swarm.html) |
| Publish | Dark | `f6540a1c5ee740fd92b6c405887537e6` | [publish.jpg](publish.jpg) | [publish.html](publish.html) |
| Settings | Dark | `da1006ab622c48578d381aebacd9354c` | [settings.jpg](settings.jpg) | [settings.html](settings.html) |
| Guides Field Manual Hub | Dark | `6753966fb3734f5fa7646979cddaf8db` | [guides-hub.png](guides-hub.png) | [guides-hub.html](guides-hub.html) |
| Guide Playbook Reader | Dark | `00e71a758c3f46f3ba43bc76646b528b` | [guides-reader.png](guides-reader.png) | [guides-reader.html](guides-reader.html) |

## Implementation notes vs mockups

- **Zero external CDNs:** Stitch HTML exports reference Google Fonts, Material Symbols, and Tailwind CDN; the live app (`apps/web`) self-hosts `@fontsource-variable/jetbrains-mono` and `@fontsource-variable/space-grotesk`, uses `lucide-react` for icons, and compiles Tailwind CSS v4 locally.
- **No fabricated telemetry:** Mockup placeholder numbers (`+18/wk`, `99.2% up`, synthetic seeder history area chart) are replaced by live computations from relay kind-2003/kind-2005 events (7-day publish bars, S:L ratio, format distribution, interactive client-side Pledge Disk budget).
