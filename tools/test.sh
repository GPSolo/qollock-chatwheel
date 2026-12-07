#!/usr/bin/env bash
# Run every offline test: the Python tests (vdata generator, data generator, id agreement) and the Node tests.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 -m unittest discover -s tests -p 'test_*.py'
node --test tests/
