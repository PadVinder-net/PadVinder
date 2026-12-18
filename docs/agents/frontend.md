# Frontend: portal and app

Read this before touching the portal's layout, navigation or pages, the app's layout, the passkey modal in the apps, forwarding between app and portal, the staging ribbon, PWA device features, or app icons and shadcn/ui.

See also [AGENTS.md](../../AGENTS.md), [permissions.md](permissions.md), [auth.md](auth.md), [testing.md](testing.md), [drains.md](drains.md), [transects.md](transects.md).

## The portal

- **Navigation.** `navigationFor(me)` (`apps/portal/src/layout/navigation.ts`) alone decides which items someone sees; new pages add their item there, and `/` goes to the first item. Hiding an item is convenience only; the API decides.
- **Order.** For everyone who manages something: Werkgroepen, Aanmeldingen, Putten (`/drains`, `/drains/{drainId}`), Trajecten (`/transects`). After Soorten: Logboek (`/audit-log`, platform admins and organization admins; `readsAuditLog(me)` in `navigation.ts`, also used by the page), then Hoofdbeheerders (`/platform-admins`) and Account verwijderen (`/delete-account`) for platform admins, then Systeemstatus.
- **Not in the navigation:** the import pages (`/drains/import`, `/drains/imports/{drainImportId}`, behind `RequireAdminRole`), linked from Putten; `/profile` (name and phone, linked from the header's name, `aria-label` "Profiel"); `/profile/passkeys` (`PasskeysPanel`, inside `RequireAdminRole`).
- **Forbidden pages** render the not-found page, as if they did not exist (`RequirePlatformAdmin`, `RequireManagesSomething` in `apps/portal/src/layout/`; also a group or organization missing from the user's lists), and follow a change of rights without a reload.
- **Logging out.** When the login screen replaces someone logged in (Log uit, or an ended session), the address goes back to `/` (`onLoggedOut` of `AuthGate` in `apps/portal/src/auth/auth-gate.tsx`), so the next person starts at their own first page. Someone who opens a page before logging in keeps it.
- **Layout.** `PortalLayout`. From `@padvinder/ui`: `Modal` for a form or details, `ConfirmDialog` for a two-button question, `showToast` for a result ("Gewone pad is gewijzigd."); the layout renders the `Toaster`. Sonner keeps toasts between renders, so component tests call `dismissAllToasts()` after each test (`apps/portal/vitest.setup.ts`).
- **Breadcrumbs.** A detail page starts with its path up to the list (`PageBreadcrumb` in `apps/portal/src/pages/page-breadcrumb.tsx`, on shadcn's `Breadcrumb` in `packages/ui/src/components/ui/breadcrumb.tsx`): `Putten > {putnummer}`, `Trajecten > {naam}`, `Trajecten > {naam} > Wijzig`, `Trajecten > Nieuw traject`. The last item is the page itself (`aria-current="page"`); the links carry no filters of the list (the back button keeps them).
- **Screen size.** Laptops and desktops; page components use the `visualViewport` story parameter ([testing.md](testing.md)).

## Forwarding between app and portal

The coordinator's request mail links to the app's address, `{origin}/app/more/membership-requests/{id}`. At the top of each app's `main.tsx`, before anything renders (so before the login), a browser on the other app's page moves there with `window.location.replace`:

- The app sends a non-phone screen from `/app/more/membership-requests` and `/app/more/membership-requests/{id}` to the portal's `/membership-requests` and `/membership-requests?request={id}` (`portalAddressFor` in `apps/mobile/src/hooks/send-to-portal.ts`). The portal sends a phone back (`appAddressFor` in `apps/portal/src/send-to-app.ts`). An ID that is not a UUID is left out.
- A phone is `isPhoneScreen(window.screen)` (`packages/ui/src/lib/is-phone.ts`): the screen's shorter side under 600 CSS pixels, so a narrow laptop window is not one.
- A build serves both apps from one origin. Under the dev servers the other app's port comes from the Vite defines `__PORTAL_DEV_PORT__` (mobile) and `__APP_DEV_PORT__` (portal), `null` in a build.
- `e2e/portal-membership-requests.spec.ts` follows the link on a laptop and a phone.

## Staging ribbon

Both apps mark staging in the window's top-right corner, fixed, when `GET /api/version` answers `environment: "staging"` (`PADVINDER_ENVIRONMENT`). The environment comes from the API, not the build: one release tarball runs on staging and production. The portal shows a purple "STAGING" ribbon; the app shows only a 20×20 px purple corner (`compact`), because the ribbon covered buttons on a phone. `EnvironmentRibbon` in `packages/ui` draws both and lets taps through; `StagingRibbon` in each app (`apps/mobile/src/components/`, `apps/portal/src/layout/`) asks the API and sits outside the crash boundary and the version gate.

## The app's layout

- **Around every route.** `RootLayout` (`apps/mobile/src/components/root-layout.tsx`) is the router's root: the connection bar (`ConnectionBar`: offline, maintenance, sending, or refused items of the field queue, [drain-checks.md](drain-checks.md), "The field queue"), the sheet of refused items (`RefusedItemsSheet`), the screen, and `<Toaster placement="app" />` for `showToast`. Tabbed screens sit inside it in `AppLayout` (the tab bar and `UpdatePrompt`); a full-screen route of its own goes beside `AppLayout`, under `RootLayout`, so it keeps the bar and the toasts without the tabs. The bar takes room in the page, never over the screen: `RootLayout` publishes its height as the CSS variable `--connection-bar-height` (`0px` without a bar), and a screen sized to the viewport, such as the map, subtracts it.
- **Maintenance.** The maintenance store (`apps/mobile/src/hooks/use-maintenance.ts`) is fed by the generated client's response interceptor (`registerMaintenanceInterceptor` in `main.tsx`) and the field queue's `send`. While it is set, `useMaintenanceRecheck` (mounted once, in `RootLayout`) asks `GET /api/version` every 30 seconds, so the state clears when nothing else sends a request.
- **Sheets.** `BottomSheet` (`packages/ui/src/components/field/`) for a question or a short list over the lower part of the screen, tab bar included: mount it to open it; it closes through Sluit, Escape and the backdrop. Large buttons inside it (`h-14 text-lg`).
- **Full-screen overlays.** The safety test covers the whole app as a modal with its own history entry ([drain-checks.md](drain-checks.md), "The safety test in the app").

## The passkey confirmation in the apps

- **Trigger.** A query or mutation failing with `passkey_required` opens the one modal (`usePasskeyConfirmation` in `packages/api-client/src/passkey-confirmation.ts`, through `createQueryClient`'s caches). Not when every observer is a background one (`backgroundRequestMeta` on the observer's `meta`, set by `useManagedWorkingGroups({ background })`, `useRequestLists` and `useMemberLists` with `{ background }`: the portal's badge and the app's Meer menu count, which leave out what they could not load; a query that is a badge and a page at once is not background), and never for a query with no observers. `requestPasskeyConfirmation` opens it without a failed request (adding a further passkey, which then takes a second tap).
- **The modal.** `PasskeyModal` (`packages/ui`), rendered once by a host: `apps/portal/src/auth/passkey-confirmation-host.tsx` in `PortalLayout`, `apps/mobile/src/auth/passkey-confirmation-host.tsx` in the mobile gate. With a passkey it asks "Bevestig dat jij het bent", without one "Maak een toegangssleutel". One ceremony at a time, only from a tap.
- **On success** it refetches me, reopens the event stream (`reopenServerEvents`: the session changed), invalidates every query (the session is new, and the eye button has no failed request) and resends waiting mutations (`mutation.execute`). A resend runs no `mutate` callback, so pages close dialogs on the mutation's state (`use-on-success.ts`), and hooks that toast a result take `onSuccess` or `onRemoved`.
- **Refetches.** Live-event, stream-reopen and mutation refetches skip a query waiting for a passkey (`waitsForPasskey`: idle with a `passkey_required` error), so a live event never reopens the modal; a page that mounts again asks again. Such a query is not retried and not refetched on window focus. `useAdminConfirmationExpiry` (mounted by both hosts) refetches when `adminConfirmedUntil` passes or moves later. Annuleer leaves the page with its usual error.
- **Hooks and texts.** `packages/api-client/src/passkeys.ts`: `usePasskeys`, `useCreatePasskey({ onCreated })`, `useRemovePasskey`, `useResetOrganizationAdminPasskeys`, `useResetPlatformAdminPasskeys`; `hasAdminRole(me)` in `membership.ts`. Dutch texts: `passkeyErrorMessage` in `packages/ui/src/lib/messages.ts`.
- **Hidden data.** Where a confirmation would show more, `PasskeyHidden` (`packages/ui`) shows a grey bar with the eye button "Toon met je toegangssleutel", which calls `requestPasskeyConfirmation`: under the group's name in the lists (the name stays), in place of `Database` on the system status (`HealthStatus`), and for contact details in `MemberDetail` and the portal's `MembersTable`. A member's detail open when the confirmation runs out shows the bar too, not the not-found text, while some group is hidden.
- **In the app.** `isAdminConfirmed(me)` and `splitByConfirmation(me, groups, now, through)` (`packages/api-client/src/membership.ts`; `through` is `"membership"` for members, `"coordination"` for requests) split groups into those seen in full and `hiddenGroups`, shown by name with the bar. Groups of administered organizations load only while `adminConfirmedUntil` lies in the future, so an organization admin who coordinates one group uses it without a modal while the others wait behind an eye button. The Meer menu shows items by full roles and counts only what it loaded. Profiel shows the button Toegangssleutels to admins only, to `/more/profile/passkeys`, which shows results inline.

## Platform constraints (PWA)

Check these before designing a feature that depends on a device capability.

| Capability            | Android (Chrome)                                                            | iPhone (Safari)                                                                                                            |
| --------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Push notifications    | Yes, also without installing                                                | Only when installed to the home screen (iOS 16.4+), permission asked after a tap                                           |
| Vibration             | Yes                                                                         | No; use sound or a clear screen                                                                                            |
| Screen wake lock      | Yes                                                                         | In an installed PWA from iOS 18.4                                                                                          |
| Background sync       | Yes                                                                         | No; buffered data is sent when the app is open again. Unused web data may be wiped after 7 days                            |
| Links open in the app | Yes, if installed                                                           | No, they open in Safari. Only a push notification opens the installed PWA                                                  |
| Install               | Own button triggers the system prompt                                       | Manually through the share menu; the app explains with pictures                                                            |
| Session after install | Kept                                                                        | Separate storage: the user logs in again                                                                                   |
| On-screen keyboard    | Shrinks the visible part of the page                                        | Covers the page without resizing it: an element fixed to the bottom ends up behind the keyboard                            |
| Location permission   | After a tap. Blocked a while after three dismissals; precise or approximate | Safari's setting is "Ask" by default; how an installed app remembers the answer is undocumented. Not tried on a real phone |

Service worker, camera and push need HTTPS, also in local development.

A sheet whose content changes while the person types (the search in "Ander dier") takes `fill` on `BottomSheet`: it keeps one height, and `useVisualViewport` (`packages/ui/src/components/field/use-visual-viewport.ts`) hangs it above the keyboard. Put what the person needs while typing in its `header`, which never scrolls away.

## Mobile app path

Base and router basename are `/app/` (the trailing slash keeps "/" inside the PWA scope); the manifest's `id`, `start_url` and `scope` are `/app/`. Service worker registration lives in `apps/mobile/src/hooks`, once per page.

## iPhone over HTTPS

Run `mkcert -install` once (interactive macOS prompt). Send `rootCA.pem` from `mkcert -CAROOT` to the phone by AirDrop or email, install the profile, and enable full trust in Settings, General, About, Certificate Trust Settings. Open `https://<LAN IP>:<MOBILE_PORT>/app/`. Android over USB needs no HTTPS: forward the port in `chrome://inspect`.

## App icon

The one source is `packages/ui/assets/icon.svg`, the brand icon; do not redraw it. `apps/mobile/public/icon.svg` and `apps/portal/public/favicon.svg` are symlinks to it. `@vite-pwa/assets-generator` (`apps/mobile/pwa-assets.config.ts`) makes the mobile PNG icons at build time (maskable and Apple touch icons full-bleed in `#c8102e`). The portal is not a PWA, so its `favicon.ico` and `apple-touch-icon-180x180.png` are committed: after changing the source, run `pnpm icons:generate` and commit the result.

## shadcn/ui

After every `shadcn add`, rewrite `import { cn } from "cn"` to `../../lib/utils` and remove the `cn` npm package. No `@/` imports: Vite does not resolve them. The generated Button is 36 px high; use the large size for touch targets.

`Collapsible` (`packages/ui/src/components/ui/collapsible.tsx`) slides open and closed with the keyframes `collapsible-down` and `collapsible-up` in `packages/ui/src/styles.css`, on Radix's measured height, and without motion when the phone asks for less.

## Scroll shadow

A panel or edge on top of a scrolling area casts a shadow on it while there is more to scroll to towards it; the shadow retracts with the last 24 px of scrolling and is gone at the end, and there is none when everything fits (the maintainer, 4 December 2026). Use `useScrollShadow` (`packages/ui/src/components/scroll-shadow/use-scroll-shadow.ts`): attach `scroller`, `content` and the `top` or `bottom` shadow element, styled with `scrollShadowClass` (`top` and `bottom` inside a `relative` wrapper of the area, `aboveFooter` on a footer panel under it). The fade is eased: `--scroll-shadow-alpha` and `--scroll-shadow-stops` in `styles.css`. Used by the safety test, the round's list, Dieren and Niet gelukt, the round's summary and `BottomSheet`; issue #87 brings it to the other places.

## State in the URL hash

`useHashParam(key)` (`packages/ui/src/lib/use-hash-param.ts`) keeps one string of UI state in the hash, read as a parameter list (`#email=noor%40example.test&step=code`), so a reload keeps it. The hash, not the query: the browser never sends it to the server. The setter uses `replaceState` with the current `history.state` (React Router's index), changes only its own key, and removes it on `null` (no `#` left when the list is empty). The whole hash is a parameter list, so a page that uses it has no plain anchors (`#section`); the maintainer, 10 December 2026. Hooks on the same key stay in sync, also after Back or an edited URL. Strings only: no JSON. Sentry never sees the hash: `scrubBrowserEvent` and `scrubBrowserBreadcrumb` cut the fragment from every URL, also a navigation breadcrumb's `from` and `to`. The address bar, history and bookmarks still show it, so keep personal data there only as long as it is needed.
