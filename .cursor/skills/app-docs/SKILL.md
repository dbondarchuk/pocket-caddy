---
name: app-docs
description: >-
  Write Pocket-Caddy product docs as Nextra pages in docs/content. Browses the
  running app, saves screenshots under docs/public/img, and adds or updates
  Markdown pages with frontmatter, _meta.ts sidebar entries, and /docs links.
  Use when the user asks to document the app, write a user guide, add help
  docs, screenshot a flow, or update the Nextra documentation.
---

# App docs for the Pocket-Caddy Nextra site

Browse the product, then publish the guide as pages in the Nextra app at `docs/`. Do not write `docs/USER_GUIDE.md`, a single combined guide, or an HTML export.

The docs app is `docs/` (port 3003). Prefer `.md` pages. Use `.mdx` when the page needs a registered docs component (for example `<CopyCommand command="..." />` for shell commands). Do not invent JSX outside registered components. Use ASCII `-` dashes in copy; avoid em/en dashes.

## Depth

| Depth | What to publish |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **quick** | One page for the happy path. A few screenshots. |
| **standard** | Default. Every page the task needs, primary actions, and a screenshot for each control or result the reader is told to find. |
| **thorough** | Standard, plus empty, error, and important alternate states on those same pages. |
| **exhaustive** | Thorough, plus settings tables and a short troubleshooting section. Still separate Nextra pages. |

Ask for the depth only when the request does not imply one. Default to **standard**.

## Where pages go

Update an existing page when the topic already has one. Add a page only when nothing covers it.

| Topic | Folder | Public URL |
| ------------------------------- | -------------------------------- | -------------------------------- |
| Install, onboarding, mocks | `docs/content/getting-started/` | `/docs/getting-started/...` |
| Sites, auth modes, import | `docs/content/sites/` | `/docs/sites/...` |
| Certificates | `docs/content/certs/` | `/docs/certs` |
| DNS providers | `docs/content/dns/` | `/docs/dns` |
| Caddy config snapshots | `docs/content/config/` | `/docs/config` |
| Settings, domain, backups | `docs/content/settings/` | `/docs/settings` |

Do not create a new top-level section unless the user asks. Register a new section in `docs/content/_meta.ts` with the existing `sectionTheme` (`timestamp: false`, `typesetting: "article"`).

The homepage is `docs/app/page.tsx` / `docs/components/home-page.tsx`, not a content file.

## Page file

```md
---
description: One sentence for search. Say what the page helps the reader do.
---

# Page title

One or two sentences: what this is for and when to use it.

## Section

Steps or explanation.

![What the screenshot shows](/img/getting-started/onboarding-caddy.png)
```

- Frontmatter is only `description`.
- The `#` heading is the article title. The sidebar label lives in `_meta.ts` and can be shorter.
- Bold the UI label the reader must find: **Sites**, **Apply**.
- One action per numbered step.
- Tips are a `### Good to know` heading, matching existing pages. Do not use callout syntax.
- Match the voice of the surrounding pages: plain language for a homelab / self-host operator, short paragraphs, no filler.

### Task page

```md
## Before you start

- What the reader needs first.

## Do the task

1. Open **Screen** and click **Action**.

![Result of the action](/img/sites/example.png)

## What happens next

- [Next page](./next-page)
```

On an `index.md`, Nextra’s page URL is the folder path with no trailing slash. Nested indexes: from `docs/content/sites/index.md`, use `./sites/creating-a-site` for a child, or `./creating-a-site` as a sibling path under the same folder. Prefer `/docs/...` absolute docs paths when linking across sections.

## Sidebar

Add the page to that folder's `_meta.ts`. Put it where a reader would look, not at the bottom by default.

```ts
"creating-a-site": "Create a site",
```

## Links

- Same folder: `./creating-a-site` with no extension.
- Another section: `/docs/settings`.
- Never link a `.md` or `.mdx` file.

## Screenshots

Save files in `docs/public/img/<section>/` and reference them as `/img/<section>/file.png`.

Take as many shots as the page needs. A step that points at a control gets a picture of that control. Prefer a tight crop of a dialog, menu, field, switch, or button over a shot of the whole screen. Use a full page only when the reader needs to see where something sits, such as a sidebar group or a finished screen.

- Name by subject: `onboarding-caddy.png`, `forward-auth.png`. No numeric prefixes.
- Size follows the subject. Do not pad a crop up to a fixed resolution.
- When the same screen uses a different layout on a phone, document both as `subject-desktop.png` and `subject-mobile.png`. Clear the phone-sized viewport before you leave that screen.
- Frame the shot so the label and the control are both in it. Leave a little padding around the element.
- A dialog, popover, or open menu is its own image.
- Wait until data has loaded. No spinners or skeletons.
- Use realistic data. Do not ship a shot of "Test" or lorem ipsum.
- Keep one theme per section. Prefer the app’s default dark theme unless documenting light mode.
- Replace a placeholder SVG when you have a real shot of the same subject.
- The in-editor browser captures the page only. Do not switch to a desktop screenshot; that would include the address bar.
- Crop from the page screenshot using the element's box. Do not invent a picture of a control you did not open.
- Do not publish a sensitive secret, raw PEM private key, or real API key in the guide text or in an image. Crop or hide those fields before the shot.
- Prefer `localhost` product URLs only in local/dev docs (for example local mocks). For published operator guides, say "your Pocket-Caddy URL" instead of a private host.

Use the Cursor browser tools: lock the tab, navigate, snapshot, hide anything that must not be published, then screenshot. For a tight shot, read the element's box and crop the saved image to it. Copy the file into `docs/public/img/...`. Clear any viewport override before you finish.

### Product server for screenshots

Prefer a local stack with mocks:

```bash
yarn mocks:reset   # optional clean slate
yarn dev:mocks     # mocks + API :8080 + Vite :5173
```

Open the UI at `http://localhost:5173` (Vite) or `http://localhost:8080`. Copy `mocks/data/env.snippet` into Setup / `.env` as needed. Keep `POCKET_CADDY_AUTH_ENABLED=false` so OIDC login is not required.

Preview the docs site at `http://localhost:3003` (`yarn docs:dev` from the repo root, or `yarn dev` from `docs/`). Confirm the new page, image, and sidebar entry. The product you document is Pocket-Caddy, not the docs site, unless the user asks for docs-site screenshots.

## Local mocks account / seed

There is no cloud signup. For onboarding screenshots, use mock Caddy Admin (`https://localhost:20221`) and mock Pocket ID (`http://127.0.0.1:9090`, API key `dev-mock-key`) from `@pocket-caddy/mocks`.

If you invent hostnames or site names for screenshots, keep them plausible (for example `grafana.home.arpa`, `git.example.com`) — not "Test" or "asdf".

Never commit real production PEMs, API keys, or `.env` files into `docs/`.

## Workflow

1. Read the matching existing pages and `_meta.ts` before writing.
2. Ask only for what you cannot see: product URL if not local, auth if required, and depth when it is ambiguous. Audience is a self-host / homelab operator unless the user says otherwise.
3. Inventory the screens the task needs. Skip pages that already say the same thing.
4. Screenshot each control the steps mention, then write or update the `.md` page. Put each image next to the step it illustrates.
5. Register new pages in `_meta.ts`.
6. Open the public docs URL and check the heading, image, links, and sidebar.
7. When the README should surface the same feature, add a short blurb and a screenshot path under `docs/public/img/` (or link to the docs page).

Navigate, screenshot, and write without stopping for each page. Ask before connecting a personal cloud DNS account with real credentials, deleting production data, or enabling auth against a real IdP.

## Quality bar

- A new user can finish the task from the page alone.
- Every screenshot sits next to the step it illustrates and has a sentence that says what it shows. A page can have many small images.
- Steps are one action each.
- The page is scannable: short sections, images next to the step they illustrate, links to the next task.
- Troubleshooting describes a failure you actually saw, not a guessed FAQ.
