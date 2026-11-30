#!/bin/bash
set -euo pipefail
# Hermes supplies the linked central site's checkout through the job's workdir.
export PATH="/opt/homebrew/bin:$PATH"
exec /opt/homebrew/bin/npm exec --offline --yes --package=node@24.22.3 -- node --import tsx scripts/stage-interlinked-edition.ts "$@"
