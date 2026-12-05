# Disk Defragmenter

A Windows 98 Disk Defragmenter simulation. The drives, filenames, and clusters exist only in memory. The page never reads or writes a real disk.

The window uses [98.css 0.1.21](https://github.com/jdan/98.css) (MIT), including its pixel font (CC BY-SA 3.0). Notices are in `vendor/98.css/`.

## Run locally

From this directory:

```bash
python3 -m http.server 8080
```

Open http://localhost:8080 . A static file URL (`file://`) will not load the modules.

Check the filesystem rules:

```bash
node test/invariants.mjs
```

## Deploy

Upload this directory as-is. There is no build step. Relative links work at the site root or under a subpath such as `https://tommi.fun/defrag/`.

## What the simulation does

Four pretend drives stay as they are until you hit Reset. Analyze sweeps the map and reports real fragmentation. Defragment moves clusters into free space, then slides whole files left to gather free space. Reserved clusters never move. If a file cannot fit in one free run, it stays fragmented. Pause, Stop, and Reset leave a consistent map. The drive list is locked while an operation is running.
