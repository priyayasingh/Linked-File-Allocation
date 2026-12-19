#include "allocation.h"

#include <stdio.h>
#include <string.h>

void setOperationResult(OperationResult *result, bool success,
                        const char *message) {
    result->success = success;
    result->steps.count = 0;
    snprintf(result->message, sizeof(result->message), "%s", message);
}

void addStep(OperationResult *result, const char *description) {
    if (result->steps.count >= MAX_STEPS) {
        return;
    }

    snprintf(result->steps.descriptions[result->steps.count],
             sizeof(result->steps.descriptions[0]), "%s", description);
    result->steps.count++;
}

void initializeDisk(DiskState *state) {
    int index;

    memset(state, 0, sizeof(*state));
    for (index = 0; index < DISK_SIZE; index++) {
        state->disk[index].blockNumber = index;
        state->disk[index].allocated = false;
        state->disk[index].nextBlock = -1;
    }
}

int findFileIndex(const DiskState *state, const char *filename) {
    int index;

    for (index = 0; index < state->fileCount; index++) {
        if (strcmp(state->files[index].name, filename) == 0) {
            return index;
        }
    }
    return -1;
}

int findFreeBlocks(const DiskState *state, int *freeBlocks, int maximum) {
    int count = 0;
    int offset;
    const int stride = 7;
    int start = state->fileCount % DISK_SIZE;

    if (maximum > DISK_SIZE) {
        maximum = DISK_SIZE;
    }

    /*
     * Visit the disk in a stride that is coprime with 40. This scans every
     * block once while selecting locations that are not adjacent.
     */
    for (offset = 0; offset < DISK_SIZE && count < maximum; offset++) {
        int blockNumber = (start + offset * stride) % DISK_SIZE;

        if (!state->disk[blockNumber].allocated) {
            freeBlocks[count++] = blockNumber;
        }
    }
    return count;
}

bool createFile(DiskState *state, const char *filename, int requestedBlocks,
                OperationResult *result) {
    int freeBlocks[DISK_SIZE];
    int freeCount;
    int index;
    char step[256];
    FileEntry *file;

    setOperationResult(result, false, "File creation failed.");

    if (filename == NULL || filename[0] == '\0') {
        snprintf(result->message, sizeof(result->message),
                 "Filename cannot be empty.");
        return false;
    }
    if (strlen(filename) > MAX_FILENAME_LENGTH) {
        snprintf(result->message, sizeof(result->message),
                 "Filename must be %d characters or fewer.", MAX_FILENAME_LENGTH);
        return false;
    }
    if (requestedBlocks < 1 || requestedBlocks > DISK_SIZE) {
        snprintf(result->message, sizeof(result->message),
                 "Block count must be between 1 and %d.", DISK_SIZE);
        return false;
    }
    if (findFileIndex(state, filename) >= 0) {
        snprintf(result->message, sizeof(result->message),
                 "A file named '%s' already exists.", filename);
        return false;
    }
    if (state->fileCount >= MAX_FILES) {
        snprintf(result->message, sizeof(result->message),
                 "The file directory is full.");
        return false;
    }

    /* Find every free block before changing state so allocation is atomic. */
    addStep(result, "Searching the disk for available blocks.");
    freeCount = findFreeBlocks(state, freeBlocks, DISK_SIZE);
    if (freeCount < requestedBlocks) {
        snprintf(result->message, sizeof(result->message),
                 "Insufficient disk space: %d free block(s), %d requested.",
                 freeCount, requestedBlocks);
        addStep(result, "The requested allocation cannot be completed.");
        return false;
    }

    file = &state->files[state->fileCount];
    memset(file, 0, sizeof(*file));
    snprintf(file->name, sizeof(file->name), "%s", filename);
    file->blockCount = requestedBlocks;
    file->startBlock = freeBlocks[0];

    /* Link the selected blocks in their allocation order. */
    for (index = 0; index < requestedBlocks; index++) {
        int blockNumber = freeBlocks[index];
        file->blocks[index] = blockNumber;
        state->disk[blockNumber].allocated = true;
        state->disk[blockNumber].nextBlock =
            (index + 1 < requestedBlocks) ? freeBlocks[index + 1] : -1;

        if (index == 0) {
            snprintf(step, sizeof(step),
                     "Block %d is allocated as the starting block.",
                     blockNumber);
        } else {
            snprintf(step, sizeof(step),
                     "Block %d points to Block %d.",
                     freeBlocks[index - 1], blockNumber);
        }
        addStep(result, step);
    }

    snprintf(step, sizeof(step),
             "Block %d is the final block; its next pointer is NULL.",
             freeBlocks[requestedBlocks - 1]);
    addStep(result, step);

    state->fileCount++;
    snprintf(result->message, sizeof(result->message),
             "File '%s' created with %d linked block(s).",
             filename, requestedBlocks);
    result->success = true;
    return true;
}

bool displayFile(const DiskState *state, const char *filename,
                 OperationResult *result) {
    int index = findFileIndex(state, filename);
    char step[256];

    setOperationResult(result, false, "File not found.");
    if (index < 0) {
        return false;
    }

    snprintf(step, sizeof(step), "File '%s' starts at Block %d.",
             state->files[index].name, state->files[index].startBlock);
    addStep(result, step);
    snprintf(step, sizeof(step), "Following the linked pointers:");
    addStep(result, step);
    result->success = true;
    snprintf(result->message, sizeof(result->message),
             "Displaying file '%s'.", filename);
    return true;
}

bool deleteFile(DiskState *state, const char *filename,
                OperationResult *result) {
    int index = findFileIndex(state, filename);
    int chainBlocks[DISK_SIZE];
    bool visited[DISK_SIZE] = {false};
    int chainCount = 0;
    int currentBlock;
    int lastIndex;
    char step[256];

    setOperationResult(result, false, "File not found.");
    if (index < 0) {
        return false;
    }

    addStep(result, "Following the file's linked chain from its starting block.");
    currentBlock = state->files[index].startBlock;
    while (true) {
        int blockIndex;
        bool belongsToFile = false;

        if (currentBlock < 0 || currentBlock >= DISK_SIZE ||
            visited[currentBlock]) {
            snprintf(result->message, sizeof(result->message),
                     "The file's linked chain is invalid; no blocks were released.");
            return false;
        }

        for (blockIndex = 0; blockIndex < state->files[index].blockCount;
             blockIndex++) {
            if (state->files[index].blocks[blockIndex] == currentBlock) {
                belongsToFile = true;
                break;
            }
        }
        if (!belongsToFile || !state->disk[currentBlock].allocated) {
            snprintf(result->message, sizeof(result->message),
                     "The file's linked chain is invalid; no blocks were released.");
            return false;
        }

        visited[currentBlock] = true;
        chainBlocks[chainCount++] = currentBlock;
        if (state->disk[currentBlock].nextBlock == -1) {
            break;
        }
        currentBlock = state->disk[currentBlock].nextBlock;
    }

    if (chainCount != state->files[index].blockCount) {
        snprintf(result->message, sizeof(result->message),
                 "The file's linked chain is invalid; no blocks were released.");
        return false;
    }

    for (currentBlock = 0; currentBlock < chainCount; currentBlock++) {
        int blockNumber = chainBlocks[currentBlock];

        state->disk[blockNumber].allocated = false;
        state->disk[blockNumber].nextBlock = -1;
        snprintf(step, sizeof(step),
                 "Block %d is released and is available again.", blockNumber);
        addStep(result, step);
    }

    lastIndex = state->fileCount - 1;
    if (index != lastIndex) {
        state->files[index] = state->files[lastIndex];
    }
    memset(&state->files[lastIndex], 0, sizeof(state->files[lastIndex]));
    state->fileCount--;

    snprintf(result->message, sizeof(result->message),
             "File '%s' deleted successfully.", filename);
    result->success = true;
    return true;
}

void displayDisk(const DiskState *state) {
    int index;

    printf("DISK BLOCKS\n");
    for (index = 0; index < DISK_SIZE; index++) {
        printf("%2d: %s, next=%d\n",
               state->disk[index].blockNumber,
               state->disk[index].allocated ? "allocated" : "free",
               state->disk[index].nextBlock);
    }
}

void displayDirectory(const DiskState *state) {
    int fileIndex;

    printf("FILE DIRECTORY\n");
    for (fileIndex = 0; fileIndex < state->fileCount; fileIndex++) {
        const FileEntry *file = &state->files[fileIndex];
        int blockIndex;

        printf("%s | blocks=%d | start=%d | chain=",
               file->name, file->blockCount, file->startBlock);
        for (blockIndex = 0; blockIndex < file->blockCount; blockIndex++) {
            printf("%d", file->blocks[blockIndex]);
            if (blockIndex + 1 < file->blockCount) {
                printf(" -> ");
            }
        }
        printf(" -> NULL\n");
    }
}

void resetDisk(DiskState *state) {
    initializeDisk(state);
}

bool loadState(DiskState *state, const char *path) {
    FILE *file = fopen(path, "rb");

    if (file == NULL) {
        initializeDisk(state);
        return true;
    }

    if (fread(state, sizeof(*state), 1, file) != 1) {
        fclose(file);
        initializeDisk(state);
        return false;
    }
    fclose(file);
    return true;
}

bool saveState(const DiskState *state, const char *path) {
    FILE *file = fopen(path, "wb");

    if (file == NULL) {
        return false;
    }
    if (fwrite(state, sizeof(*state), 1, file) != 1) {
        fclose(file);
        return false;
    }
    return fclose(file) == 0;
}
