#!/usr/bin/env bash
# Run from the connector after applying a patch to its matching T3 checkout.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
export T3_CHECKOUT=$(cd "${T3_CHECKOUT:?Set T3_CHECKOUT to a disposable checkout}" && pwd)
cd "$root"
node --test helper/*.test.ts
cmp helper/wire.ts "$T3_CHECKOUT/apps/web/src/roam/wire.ts"
node checks/profile.ts
./checks/replay.sh
cd "$T3_CHECKOUT"
mapfile -t paths < <(git diff --name-only HEAD -- apps/web/src | grep -E '\.tsx?$')
[[ ${#paths[@]} -gt 0 ]] || { echo 'No frontend changes detected.' >&2; exit 1; }
vp run check "${paths[@]}"
vp exec effect-tsgo tsc --noEmit --project apps/web/tsconfig.json
vp run i18n:check
if [[ -n "${ROAM_ISOLATED_TESTS:-}" ]];then
  # Only the external favicon response is synthetic. Keep the privacy assertions intact.
  cp apps/web/vite.config.ts /tmp/roam-vite.config.ts
  trap 'cp /tmp/roam-vite.config.ts apps/web/vite.config.ts' EXIT
  /usr/bin/python3 "$root/updates/favicon.py"
fi
vp test run packages/contracts/src/composerContext.test.ts packages/shared/src/composerContextReferences.test.ts \
  apps/web/src/{roam/references,composer-logic,lib/composerContextRecords}.test.ts \
  apps/web/src/components/settings/{settingsSearch.test.ts,SettingsSidebarNav.composition.browser.test.tsx} \
  apps/web/src/components/{ChatView.logic,chat/queuedMessageEdit}.test.ts \
  apps/web/src/components/{ChatView,ChatMarkdown,chat/useQueuedRunEdit}.browser.test.tsx
if [[ -n "${ROAM_ISOLATED_TESTS:-}" ]];then
  cp /tmp/roam-vite.config.ts apps/web/vite.config.ts
  trap - EXIT
fi
cd apps/web
if [[ -n "${ROAM_BUILD_ID:-}" ]];then
  vp build --base "/builds/$ROAM_BUILD_ID/"
else
  vp build
fi
