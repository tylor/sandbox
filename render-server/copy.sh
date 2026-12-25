#!/bin/sh
# The office planner is a plain page, so it keeps its own copy of the shared camera and gallery.
cp "$(dirname "$0")/studio.js" "$(dirname "$0")/../office-desks/studio.js"
