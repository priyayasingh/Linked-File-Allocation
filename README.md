# Linked File Allocation Visualizer

A complete Operating Systems lab project that demonstrates linked file allocation with a real C allocation engine, a Flask API bridge, and an interactive browser dashboard.

## Features

- Create, delete, and reset files on a 40-block simulated disk.
- Run the allocation algorithm in C and persist its current state locally.
- Visualize allocated/free blocks, file chains, linked arrows, and the final `NULL` pointer.
- Step through the algorithm with play, pause, next, previous, reset, and speed controls.
- View live disk utilization and allocation statistics.

## Technologies

- C11 for allocation, deletion, disk state, and JSON output.
- Python 3 and Flask for the HTTP API and static frontend.
- HTML, CSS, and vanilla JavaScript for the visualizer.
- GCC to compile the C engine; Gunicorn to serve the Flask application on Render.

## Project structure

```text
Linked_File_Allocation/
├── backend/
│   ├── main.c             # C command-line interface and JSON output
│   ├── allocation.c       # Linked allocation algorithm
│   ├── allocation.h       # Data structures and function declarations
│   ├── server.py          # Flask API bridge
│   ├── test_api.py        # Integration tests
│   └── data/              # Persistent C disk state
├── frontend/
│   ├── index.html
│   ├── style.css
│   └── script.js
├── .gitignore
├── render.yaml          # Render Blueprint deployment settings
├── requirements.txt
├── run.sh
└── README.md
```

## How the system works

1. The browser sends a create/delete/reset request to Flask.
2. Flask validates the request and invokes the compiled C program.
3. The C program updates the disk structures and stores the state in `backend/data/disk_state.bin`.
4. The C program returns structured JSON containing disk blocks, files, statistics, and animation steps.
5. Flask sends that JSON to the browser.
6. JavaScript updates the disk grid, file table, statistics, and SVG arrows.

The allocation algorithm is implemented in C. Python does not allocate or deallocate blocks.

## Ubuntu / WSL setup

Open Ubuntu WSL and enter the Windows project directory:

```bash
cd /mnt/c/Users/priya/OneDrive/Desktop/os/Linked_File_Allocation
```

Install the required system tools:

```bash
sudo apt update
sudo apt install -y build-essential python3 python3-venv
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements.txt
chmod +x run.sh
```

## Compile and run

Use the included script:

```bash
./run.sh
```

Or run the compile and server steps manually:

```bash
mkdir -p backend/data
gcc -std=c11 -Wall -Wextra -Wpedantic -O2 \
    backend/main.c backend/allocation.c \
    -o backend/allocation_engine

python3 -m flask --app backend.server run --host 0.0.0.0 --port "${PORT:-5000}"
```

Open:

```text
http://127.0.0.1:5000
```

The Flask server also serves the frontend, so there is no separate frontend server.

## Deploy on Render

The included `render.yaml` configures a free Render web service. Render installs the Python dependencies, compiles the C engine with GCC during the build, and starts the Flask application with Gunicorn on `0.0.0.0:$PORT`.

1. Push this project folder to a GitHub repository (see the GitHub steps below).
2. In Render, choose **New +** → **Blueprint** and connect the GitHub repository.
3. Confirm the `linked-file-allocation-visualizer` service from `render.yaml` and deploy it.
4. When deployment finishes, open the `.onrender.com` URL Render provides and test creating and deleting a file.

The free Render filesystem is ephemeral. Simulated disk state can be cleared when the service restarts or is redeployed; this project does not store real user files.

## Publish this project to GitHub

Create an empty repository on GitHub (do not initialize it with a README, license, or `.gitignore`), then run these commands in PowerShell from the `Linked_File_Allocation` folder. Replace the two placeholders with your GitHub username and repository name:

```powershell
git init
git add .
git status
git commit -m "Prepare linked allocation visualizer for deployment"
git branch -M main
git remote add origin https://github.com/<YOUR_GITHUB_USERNAME>/<YOUR_REPOSITORY>.git
git push -u origin main
```

Before committing, check `git status` to confirm that `.venv`, compiled C binaries, Python caches, `.env` files, and `backend/data/disk_state.bin` are ignored. Do not put passwords, API keys, or other secrets in the repository.

## Run tests

With the virtual environment active:

```bash
python3 backend/test_api.py
```

The test verifies creation, multiple files, non-contiguous allocation, deletion, freed-block reuse, insufficient disk space, invalid input, and reset.

## API endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/disk` | Return disk blocks, files, and statistics |
| GET | `/api/files` | Return the file directory |
| POST | `/api/create` | Create a file using `{"filename":"A","blocks":4}` |
| POST | `/api/delete` | Delete a file using `{"filename":"A"}` |
| POST | `/api/reset` | Release all blocks and remove every file |

## C algorithm summary

- `initializeDisk()` creates 40 free blocks with `nextBlock = -1`.
- `findFreeBlocks()` walks the disk with a stride of 7, selecting scattered free blocks.
- `createFile()` allocates the requested free blocks and links each block to the next.
- The last block is linked to `-1`, which represents `NULL`.
- The directory stores the file name, block count, starting block, and block sequence.
- `deleteFile()` follows the `nextBlock` pointers from the starting block and releases every block.
- `resetDisk()` initializes all blocks again.

The C engine deliberately uses a scattered scan pattern, so a file's blocks are not adjacent. The visualizer draws arrows between the actual backend-returned block numbers to show that linked allocation does not require physical adjacency.

## Viva explanation

**What is linked allocation?**

Linked allocation stores a file as a chain of disk blocks. The directory stores the address of the first block, and each block contains the address of the next block.

**Why does it support non-contiguous storage?**

The file does not need one continuous region. A block can point to any other free block, so the file can occupy scattered locations.

**What is a pointer in this project?**

The `nextBlock` field in each `DiskBlock` structure stores the number of the next block. A value of `-1` means `NULL`.

**What happens during deletion?**

The program follows the file's `nextBlock` pointers from the starting block, validates that every visited block belongs to that file, marks those blocks free, clears their pointers, and removes the file from the directory.

**Advantages**

- No external fragmentation.
- Files can grow without moving existing data.
- Allocation is simple.

**Disadvantages**

- Sequential access is slower than contiguous allocation.
- A damaged pointer can make later data unreachable.
- Pointer storage adds overhead.
