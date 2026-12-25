# Render server

Renders what you frame in the office or home planner, in Blender, on this computer.

    node render-server/server.mjs

Then open a planner from its own local address, go to First person and press Camera. Finished
pictures are saved in that planner's `renders/` folder, and its Render tab shows them whether or not
the server is running.

- Needs Node 20 or later and Blender. Set `BLENDER` if it is somewhere unusual.
- It only listens on this computer, and only answers the addresses in each planner's `render.config.json`.
- One picture renders at a time. Removed pictures move to `renders/removed/`.
- `studio.js` is the camera and gallery both planners share. The home planner bundles it
  (`home-planner/build.sh`). The office planner uses a copy, so run `copy.sh` after changing it.
- `camera_fx.py` adds the flash and movement before a render, and `grade.py` applies the look and grain after it.
