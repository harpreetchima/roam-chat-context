#!/usr/bin/env bash
# Run only the connector's offline replay tests, in the server's test project.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "${T3_CHECKOUT:?Set T3_CHECKOUT to a disposable checkout}"
source_file="$root/checks/RoamContext.integration.test.ts"
dest=apps/server/src/orchestration-v2/testkit/RoamContext.integration.test.ts
stage_test() {
  if [[ -f apps/server/testkit/ProviderReplayHarness.ts ]]; then
    # The second nightly moved the testkit and renamed the two adapters.
    sed -e 's#../../../../web/src/roam/#../../web/src/roam/#' \
        -e 's#"../Adapters/#"../src/orchestration-v2/Adapters/#' \
        -e 's/AdapterV2.testkit/Adapter.testkit/g' "$source_file"
  else
    cat "$source_file"
  fi
}
if [[ -f apps/server/testkit/ProviderReplayHarness.ts ]]; then
  dest=apps/server/testkit/RoamContext.integration.test.ts
fi
( set -C; stage_test > "$dest" )
trap 'rm -f "$dest"' EXIT
vp test run "$dest" "$@"
