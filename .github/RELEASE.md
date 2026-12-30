# Releasing Vespin for macOS

Releases are cut by pushing a `vX.Y.Z` tag. GitHub Actions does the rest: the **Release**
workflow builds, signs, notarizes, staples, and validates an arm64 macOS app with
electron-builder on GitHub's `xcode-27` runner (Xcode 27.1; the app's Icon Composer icon
needs Xcode 26's `actool` or later), then publishes the GitHub Release and uploads
every asset. The Apple, PostHog, and Sentry secrets the workflow needs are configured on
this repository, so here the tag push is the whole release.

The workflow's first job asks whether the signing certificate secret exists, because a
job-level `if` cannot read the `secrets` context. Where it does not exist, a fork or a
repository whose secrets were cleared, a tag push skips the release job without failing
it, and the release is cut by hand from a Mac (see "Emergency fallback" below). The job
never prints a secret. A manual dispatch bypasses the guard on purpose, so a rehearsal
run without credentials fails loudly at the secret check instead of silently doing
nothing.

## What a release publishes

Seven assets, and every one of them is load-bearing:

| Asset | Why it exists |
| --- | --- |
| `Vespin-X.Y.Z-arm64.dmg` | The versioned, notarized, stapled disk image |
| `Vespin-X.Y.Z-arm64.dmg.sha256` | Its checksum |
| `Vespin.dmg` | A version-free copy of the same DMG — the asset the website's download button reaches through `releases/latest/download/Vespin.dmg`, which is why its name must never change |
| `Vespin-X.Y.Z-macos-arm64.zip` | The archive electron-updater downloads |
| `Vespin-X.Y.Z-macos-arm64.zip.sha256` | Its checksum |
| `Vespin-X.Y.Z-macos-arm64.zip.blockmap` | The zip's block map, which electron-updater reads beside it to download only the blocks that changed since the installed build's zip |
| `latest-mac.yml` | The electron-updater manifest the app updates from through `releases/latest/download/latest-mac.yml`; it names the zip beside it with a relative URL and carries its sha512, so its name must never change either |

Nothing is published until all seven are verified: `Vespin.dmg` must be byte-identical
to the versioned DMG, both checksums must verify, the DMG must pass `codesign`, `spctl`,
`stapler validate`, and `hdiutil verify`, the app must be arm64-only, hardened-runtime,
`Notarized Developer ID`, and carrying `VESPIN-LICENSE.txt`, `latest-mac.yml` must name
the zip with a relative URL and carry both `sha512` and `size`. The build itself refuses a zip
block map that is missing or whose blocks do not add up to the zip's size.

Differential updates come from the updater's cache, since an installed version's own block
map is never reachable under `releases/latest/download/`: counting from V1, the first release
that publishes one, V1→V2 and V2→V3 still download the whole zip, and V3→V4 is the first to
download only changed blocks. The updater asks for one byte range at a time (GitHub's asset
host answers a multi-range request with 501), and any failure falls back to the whole zip.

Every build's Sentry SDK reports under the release `Vespin@X.Y.Z`, the name the
build bakes into main beside the one it uploads maps under, and under the
environment of the Vespin it is: `production` for a Developer ID package, `test`
for an ad-hoc `Vespin Test` package, and `development` for `electron .`. When
`SENTRY_AUTH_TOKEN` is present, the build ends with `sentry-cli`: it creates that
release, stamps every JavaScript file it wrote (main, the preload, the code coloring
process, and every renderer entry and split chunk) and its map with a debug ID, and
uploads the maps, before electron-builder packages the app; a refused upload warns and
the build goes on. The
maps are written beside the bundles, named by no `sourceMappingURL` comment,
and excluded from the app bundle; ordinary local builds need neither Sentry
value and upload nothing, and neither does a rehearsal (below).

## Cut a release

1. **Prepare and merge the version PR.** Bump `apps/desktop/package.json` and add the
   release's entry to `CHANGELOG.md` at the repository root in the same change. The
   landing page renders that file at `/changelog`. The entry's heading dates the release
   by the day its tag will be pushed in Eastern time (America/New_York), whatever zone you
   are in: `TZ=America/New_York date +%F` prints it. Write the entry as
   [Write the changelog entry](#write-the-changelog-entry) describes. Merge it through
   protected `main` like any other change.

2. **Confirm the hosted service is live.** The service deploys from `main` on merge while
   the desktop ships on the tag, so a build released ahead of its service answers 404
   where a feature expected an endpoint.

3. **Tag the merged commit.** The tag must point at the squash-merged commit on `main`
   and its version must match `apps/desktop/package.json` exactly; the workflow refuses a
   tag that does not.

   ```sh
   git fetch origin main
   git tag v0.1.0 origin/main
   ```

4. **Push the tag.** This is the human release decision — the workflow creates no
   credentials and pushes no tags. Where the push lands on another day in Eastern time
   than the changelog entry's heading, past midnight or after a failed run re-pushed the
   tag, correct the heading's date in a follow-up PR.

   ```sh
   git push origin v0.1.0
   ```

5. **Let Actions finish.** The run bootstraps the workspace, imports the Developer ID
   certificate into a throwaway keychain, builds the signed and
   notarized artifacts, validates them, and then creates a published, non-draft release
   titled `Vespin X.Y.Z` with generated notes and uploads all seven assets. The keychain is
   removed whether the run succeeds or fails. The run does not run the tests: the tagged
   commit already passed CI on Linux, and no workflow runs the tests on a Mac.

Re-running the workflow on the same tag is safe: an existing release is reused and its
assets are replaced with `gh release upload --clobber`. The release must stay non-draft
and non-prerelease — `releases/latest` and the app's own update check both ignore drafts
and prereleases, so a draft is a release nobody can reach.

## Write the changelog entry

The landing page renders `CHANGELOG.md` at `vespin.dev/changelog`, ten releases a page,
and each release at `vespin.dev/changelog/<version>`.

**Heading.** Exactly `## <version> — <YYYY-MM-DD>` (`scripts/repository-checks.sh`
enforces it). The date is the day the tag is pushed in Eastern time, never UTC. A
release's first feature section, first paragraph, and first screenshot become the title,
description, and image of its share card.

**Style.** Short, plain, and skimmable: say what changed for the reader, never how it
works. A big feature gets a `###` section named for it, with one or two short sentences
and a screenshot where one helps. Everything else goes under these sections, in order:

- `### Improvements`: present tense, to "you"
- `### Fixes`: "Fixed <symptom you could see>"
- `### Misc`: brand, packaging, documentation; "Added/Updated …"

A bullet is one short sentence of about a dozen words with no trailing period. Use
everyday words over internal ones, name features and shortcuts concretely, and fold small
related changes into one bullet. A feature behind Settings › Experimental stays out until
the release that graduates it.

**Links.** Every bullet and feature section links the pull requests that made it, as
`([#123](https://github.com/ReviewStage/vespin/pull/123))`. A bullet's links close its
last line, or continue on indented lines when they pass 80 columns. A feature section's
links stand on their own lines under its prose and above its screenshot. Work merged
through an integration branch links the pull requests behind it beside the one that
landed it. Entries before
0.25.0 were written at ReviewStage/luke and stay as written.

**Screenshots.** Upload finished PNGs to the public `vespin-public-assets` Vercel Blob
store with `pnpm assets:upload --prefix changelog/<version> <files...>` (pull
`PUBLIC_ASSETS_READ_WRITE_TOKEN` with `vercel env pull --environment=development`) and
link their printed public CDN URLs in `CHANGELOG.md`; a release email's pictures go under
`--prefix changelog/email/<date>`. Nothing is committed to `apps/web/public/changelog/`, and
`vespin.dev/changelog/<path>` image URLs redirect to the store. Each is taken from
the release's own build in fixture mode, staged for the one feature it shows, and framed by
`scripts/changelog-screenshot.sh`; the `changelog-screenshots` skill
(`.agents/skills/changelog-screenshots`) is the method and names the signed-in account
every picture uses. A section gets a picture only where one helps, and no two share a
composition. Each is the whole window at 1600 by 1000 points or, with `--crop`, a
same-height close-up cut from it. A picture shows the state the feature is for, never an
error or empty state unless that state is the news, with invented data only (the Stage
world in `@repo/demo`), no development chrome, and times minutes or days before the capture. A UI change gets a new screenshot in the release that
changed it, and a screenshot redone later is taken from that release's commit.

## Rehearse the release

Run the **Release** workflow from the Actions tab with **Run workflow**. A manual dispatch
runs the identical build, signing, notarization, and validation path but publishes
nothing: no release is created, no assets are attached, and no source maps are uploaded
to Sentry. The seven release artifacts are kept as a workflow artifact for
14 days instead.

This is what to run after changing credentials, the signing or notarization setup, the
packaging configuration, or the workflow itself — it proves the whole path works before a
tag commits the repository to a release.

## Verify after a release

Confirm the three consumers see the build:

```sh
curl -sI -o /dev/null -w '%{http_code}\n' \
  https://github.com/ReviewStage/vespin/releases/latest/download/Vespin.dmg
curl -s https://api.github.com/repos/ReviewStage/vespin/releases/latest | grep tag_name
curl -sL https://github.com/ReviewStage/vespin/releases/latest/download/latest-mac.yml
```

To check a downloaded build by hand, keep the zip and its checksum file in the same
directory and verify the checksum:

```sh
shasum -a 256 -c Vespin-0.1.0-macos-arm64.zip.sha256
```

After unzipping, ask Gatekeeper to assess the application:

```sh
spctl -a -t exec -vv Vespin.app
```

A successful assessment identifies the source as `Notarized Developer ID`.

## Host releases

The host daemon (`apps/host`, `@repo/host-daemon`) is released apart from the desktop app by
the **Release host** workflow (`.github/workflows/release-host.yml`). It runs when a
`host-vX.Y.Z` tag is pushed, and the version must match `apps/host/package.json`; the
workflow refuses a tag that does not.

The workflow builds a tarball for linux-x64, linux-arm64, and darwin-arm64, each with a
`.sha256` file, and checks that the packaged daemon reports the tag's version. It creates the
GitHub release as a draft, uploads all six files, and only then publishes it. It never marks
the release as latest, because the desktop's download link and its updater read
`releases/latest`. A manual dispatch is a rehearsal: it builds the tarballs and keeps them as
workflow artifacts, and publishes nothing.

The served install script installs only the release that `HOST_RELEASE` names, in
`packages/features/src/host-release.ts`. After the workflow publishes a release, open a pull
request that moves `HOST_RELEASE` to the new version and its digests, which the workflow
prints and the `.sha256` files carry. Until it merges, the install script keeps installing the
previous release.

## iOS releases

The iOS app (`apps/mobile`) reaches testers through TestFlight, by the **Release iOS**
workflow (`.github/workflows/release-ios.yml`) on GitHub's `xcode-27` runner with Xcode 27.1. It
runs on an `ios-vX.Y.Z` tag, whose version must match `version` in
`apps/mobile/package.json`, which `app.config.ts` reads, and on a manual dispatch. Both
build, upload, and hand the build to every tester group, as below; a dispatch given a
`build_number` only hands that uploaded build out.

The run generates the native project with `expo prebuild` and archives it signed to run
locally: an ad-hoc signature, which needs no certificate and never reaches the account,
but keeps each target's entitlements for the export to read. It then exports the archive
with `xcodebuild -exportArchive` and `apps/mobile/release/ExportOptions.plist` through an
App Store Connect API key of its own, which signs the app and its three extensions with
Apple's cloud-managed distribution certificate: once to a local `.ipa` it checks, then
again to upload. The archive is never signed automatically, since a runner's keychain
starts empty and automatic signing would create an Apple Development certificate on every
run until the team reaches Apple's cap, and never unsigned, since an unsigned archive
carries no entitlements to export. Its build number is the run's number, a whole number as
TestFlight lists it. A re-run keeps that number, which App Store Connect refuses once it has
uploaded, so a build after an upload is a fresh run. The build carries
`aps-environment: production`, which the run checks in the exported app.

The export registers each target's App ID and makes its profiles, but the App Group the
app and its extensions share (`group.dev.vespin.ios`, `APP_GROUP` in `app.config.ts`) is
registered by hand, once, in the Apple Developer account under **Certificates,
Identifiers & Profiles → Identifiers**: add it under **App Groups**, then turn on
**App Groups** with that group ticked on every App ID whose target names it in
`app.config.ts`: `dev.vespin.ios`, `dev.vespin.ios.NotificationService`,
`dev.vespin.ios.AgentsLiveActivity`, and `dev.vespin.ios.ShareExtension`, and each later
extension that shares it. An App ID
that lacks it fails the export with no profile matching its entitlements.

It needs an App Store Connect API key apart from the Mac release's, whose role is
**Admin**, because the export creates the App Store profiles on the first run and signs
through the cloud-managed distribution certificate, and only an Admin key may: the access
to cloud-managed distribution certificates App Store Connect offers an App Manager is
given to people, never to a key.
The Developer role the Mac's notarization key holds cannot upload at all. Create it under
**Users and Access → Integrations**, download its `.p8` at once, and set it as three
secrets, beside the repository **variable** `APPLE_TEAM_ID`, the paid team's
ten-character ID from the Apple Developer account's Membership details:

| Name | Kind | Purpose |
| --- | --- | --- |
| `APP_STORE_CONNECT_KEY_P8_BASE64` | Secret | Base64-encoded `.p8` private key of the iOS key |
| `APP_STORE_CONNECT_KEY_ID` | Secret | Its key ID |
| `APP_STORE_CONNECT_ISSUER_ID` | Secret | Its issuer ID |
| `APPLE_TEAM_ID` | Variable | The team the app is signed for |

As on the Mac, a tag push without them skips the upload job cleanly, and a dispatch fails
at the secret check naming the one that is missing. From macOS:

```sh
base64 -i AuthKey_KEYID.p8 | gh secret set APP_STORE_CONNECT_KEY_P8_BASE64
printf '%s' 'KEYID' | gh secret set APP_STORE_CONNECT_KEY_ID
printf '%s' 'issuer-uuid' | gh secret set APP_STORE_CONNECT_ISSUER_ID
gh variable set APPLE_TEAM_ID --body 'TEAMID'
```

Its crash reports go to Sentry's `vespin-ios` project, whose DSN the iOS workflows read
from the `SENTRY_IOS_DSN` secret; its source maps and dSYMs upload there with the shared
`SENTRY_AUTH_TOKEN`.

To cut a build, bump `version` in `apps/mobile/package.json` through a merged PR, then
tag the merged commit with that version in place of `X.Y.Z`:

```sh
git fetch origin main
git tag ios-vX.Y.Z origin/main
git push origin ios-vX.Y.Z
```

A build may also come from a release branch rather than `main`, when the commit a gate
proved is not `main`'s head or `main` carries a change the build must leave out: branch
from that commit, add the `version` bump as the branch's last commit, tag that commit, and
land the same bump on `main` by PR. The workflow builds whatever commit the tag names and
checks only that the tag matches `version`. Push an `ios-v*` tag in a push of its own,
since GitHub starts no workflow for a push of more than three tags.

The build appears in App Store Connect under TestFlight once Apple finishes processing it,
usually within half an hour, and reaches the internal "Vespin team" group at once, since
that group distributes every build automatically. The run's second job, **Hand the build
to every tester group**, waits for that processing and then runs the fastlane on the
runner's image (`fastlane run upload_to_testflight` with `distribute_only`, configured by
its `PILOT_*` environment): it sets the build's What to Test, submits it for Beta App
Review, and adds it to the external "Users" group, whose testers get it once Apple
approves the review, usually within a day. `PILOT_GROUPS` names every external group;
an internal group with automatic distribution is left out, since App Store Connect
refuses to add a build to one by hand. External testing reads the app's Test Information
and Beta App Review details (contact, sign-in, notes) from App Store Connect, where they
are kept, so a submission that lacks one fails naming it.

To hand an uploaded build to every group without building, dispatch the workflow with
its build number:

```sh
gh workflow run release-ios.yml --ref main -f build_number=123
```

## GitHub Actions secrets

All eight are configured. This section is for rotating them or standing the workflow up
somewhere else; the workflow fails its secret check if any one is missing.

| Secret | Purpose | Source |
| --- | --- | --- |
| `MACOS_CERTIFICATE_P12_BASE64` | Base64-encoded Developer ID Application certificate and private key | A `.p12` export from Keychain Access or Xcode |
| `MACOS_CERTIFICATE_PASSWORD` | Password protecting the `.p12` export | The password chosen during export |
| `APPLE_API_KEY_P8_BASE64` | Base64-encoded App Store Connect API private key | The downloaded `.p8` file from App Store Connect |
| `APPLE_API_KEY_ID` | Identifies the App Store Connect API key | App Store Connect, Users and Access, Integrations |
| `APPLE_API_ISSUER_ID` | Identifies the App Store Connect API key issuer | App Store Connect, Users and Access, Integrations |
| `POSTHOG_PROJECT_API_KEY` | PostHog project key, baked into main and the renderer at build time. A build without it uses `POSTHOG_PUBLIC_PROJECT_TOKEN` in `packages/features/src/posthog-proxy.ts`. Only a build with `APP_CODESIGN_IDENTITY` set sends analytics or records; every other build only reads flags | PostHog, Project settings → Project API key |
| `SENTRY_DSN` | Sentry project DSN, baked into main; a build without it sends no crash reports | Sentry, `vespin-desktop` → Client Keys |
| `SENTRY_AUTH_TOKEN` | Secret build token used only to upload source maps for `Vespin@X.Y.Z` | Sentry, Organization Settings → Auth → Auth Tokens |

### Export the signing certificate

Install or create the **Developer ID Application** certificate through Xcode's account
settings or the Apple Developer portal. In Keychain Access, select the certificate and its
private key, export both as a password-protected `.p12`, and keep the export out of the
repository.

Create a team App Store Connect API key under **Users and Access → Integrations** with the
Developer role. Download its `.p8` file immediately; Apple only offers the private key for
download once. Record its key ID and issuer ID.

From macOS, set the repository secrets with the GitHub CLI:

```sh
base64 -i DeveloperIDApplication.p12 | gh secret set MACOS_CERTIFICATE_P12_BASE64
base64 -i AuthKey_KEYID.p8 | gh secret set APPLE_API_KEY_P8_BASE64
printf '%s' 'KEYID' | gh secret set APPLE_API_KEY_ID
printf '%s' 'issuer-uuid' | gh secret set APPLE_API_ISSUER_ID
gh secret set MACOS_CERTIFICATE_PASSWORD
gh secret set POSTHOG_PROJECT_API_KEY
gh secret set SENTRY_DSN
gh secret set SENTRY_AUTH_TOKEN
```

The commands use macOS `base64`, where `-i` names an input file. The final four read the
value from a prompt rather than from shell history, which is how any secret worth
protecting should be entered.

After rotating anything here, dispatch a rehearsal run before the next tag.

## Moving to another signing team

Squirrel.Mac, under electron-updater, installs an update only where the new bundle
satisfies the installed app's designated requirement, and the requirement codesign writes
by default names the signing team alone. So an app signed by one team refuses every
update signed by another, and a team can only change through a **bridge release**: one
still signed by the old team whose bundle carries an explicit requirement accepting either
team's Developer ID. Installs on the bridge, or any later build, then take an update
signed by the new team; installs older than the bridge do not, and are stuck until their
owner downloads the DMG by hand.

The app bundle is signed with that requirement by `signElectronBuilderApp`
(`apps/desktop/scripts/electron-builder-hooks.mjs`): `macAppDesignatedRequirement` in
`apps/desktop/scripts/package-config.mjs` names every team in `MAC_SIGNING_TEAM_ID`, the
retiring team and Stage Incorporated's. Nested code keeps codesign's own requirement, since
one naming the app's identifier would fail every nested check. After signing, the build
reads the requirement back with `codesign -d -r-` and refuses to go on where it does not
name every team, so a release cannot lose the bridge unnoticed. An ad-hoc package carries
no such requirement. To see what an installed build accepts:

```sh
codesign -d -r- /Applications/Vespin.app
```

The switch itself is a change of credentials, not of code:

1. **Ship the bridge** under the retiring team and leave it out long enough that the
   installs still updating have taken it. `app:launch` in PostHog carries `app_version`;
   the switch is safe for whoever launched a bridge build or later.
2. **Create the new team's Developer ID Application certificate.** Only the team's Account
   Holder can, under **Certificates, Identifiers & Profiles → Certificates**, from a
   certificate signing request Keychain Access makes on their Mac (**Keychain Access →
   Certificate Assistant → Request a Certificate From a Certificate Authority**, saved to
   disk). Install the downloaded certificate on that Mac and export it with its private key
   as a password-protected `.p12`, as "Export the signing certificate" above says.
3. **Create the new team's App Store Connect API key** for notarization, with the
   Developer role, under **Users and Access → Integrations**, and download its `.p8` at
   once. Notarization must come from the team that signed, so the old team's key stops
   working the moment the certificate changes.
4. **Replace the five Apple secrets**: `MACOS_CERTIFICATE_P12_BASE64`,
   `MACOS_CERTIFICATE_PASSWORD`, `APPLE_API_KEY_P8_BASE64`, `APPLE_API_KEY_ID`, and
   `APPLE_API_ISSUER_ID`, with the commands under "GitHub Actions secrets". The workflow
   and its scripts never name a team, so nothing else changes.
5. **Rehearse** with a manual dispatch, and on the rehearsal's unzipped app check that
   `codesign -dvv` names the new team's `Authority=Developer ID Application` and that
   `codesign -d -r-` still prints the bridge requirement. Install that app over a bridge
   install on a Mac to see what macOS asks for again: its Keychain item, since the
   Keychain trusts the app that made an item by its signature, and every permission the
   app holds, since macOS ties a grant to the signing team.
6. **Tag the switch release.** Its changelog entry says what the switch costs an install
   in plain words: signing in again once where macOS does not let the new build read the
   old one's Keychain item, and granting again any permission the app held, such as the
   microphone or a folder. `PRIVACY.md` says the same where it describes what the Mac
   keeps.
7. **Drop the retiring team** from `MAC_SIGNING_TEAM_ID` in a later release, once no
   install that could still update is older than the switch; a build signed by the new
   team never needs it.

## Emergency fallback: release from a Mac

**Use this only when Actions cannot cut the release** — the hosted path above is the
release process. Everything below runs from a Mac holding the Developer ID identity and a
stored `vespin-notary` notarytool profile
(`xcrun notarytool store-credentials vespin-notary`), plus a `gh` login with write access.

```sh
export APP_CODESIGN_IDENTITY='Your Name (TEAMID)'
export POSTHOG_PROJECT_API_KEY='phc_…'                  # from PostHog project settings
export SENTRY_DSN='https://…'                            # from the vespin-desktop project
export SENTRY_AUTH_TOKEN='sntrys_…'                     # source-map upload token
pnpm release:macos                    # signs, notarizes, staples; writes the DMG, zip, and manifest
git tag v0.1.1 && git push origin v0.1.1
./scripts/release/publish-github.sh   # creates the release and uploads every asset
```

`APP_CODESIGN_IDENTITY` goes to electron-builder's `mac.identity` unchanged, which
expects the identity's name **without** the `Developer ID Application:` prefix — the
common name and team identifier alone, as in `Your Name (TEAMID)`. Run
`security find-identity -v -p codesigning` to read the exact name off the certificate.

The PostHog and Sentry values are supplied while packaging, and
`scripts/release-macos.sh` refuses to run without them rather than shipping a
DMG whose analytics, crash reporting, or symbolication is silently missing. They are the same values the Actions secrets hold.

Electron-builder writes the distribution artifacts under `artifacts/release-builder/`, and
the publish script is what knows the asset set: it refuses to publish unless all seven are
present, refuses a tag that does not exist, and creates a published, non-draft
release. Re-running it is supported only while the release is a draft: assets are
replaced with `--clobber` before publishing. An already published release is refused;
bump the version and cut a new tag, or delete the release by hand before retrying.

Then run the checks under "Verify after a release" above, and afterwards find out why
Actions could not cut the release — a hand-cut release is a workflow bug left standing.
