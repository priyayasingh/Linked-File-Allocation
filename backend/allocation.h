#ifndef ALLOCATION_H
#define ALLOCATION_H

#include <stdbool.h>

#define DISK_SIZE 40
#define MAX_FILES 40
#define MAX_FILENAME_LENGTH 63
#define MAX_STEPS 80

typedef struct {
    int blockNumber;
    bool allocated;
    int nextBlock;
} DiskBlock;

typedef struct {
    char name[MAX_FILENAME_LENGTH + 1];
    int blockCount;
    int startBlock;
    int blocks[DISK_SIZE];
} FileEntry;

typedef struct {
    DiskBlock disk[DISK_SIZE];
    FileEntry files[MAX_FILES];
    int fileCount;
} DiskState;

typedef struct {
    char descriptions[MAX_STEPS][256];
    int count;
} SimulationSteps;

typedef struct {
    bool success;
    char message[256];
    SimulationSteps steps;
} OperationResult;

void initializeDisk(DiskState *state);
bool createFile(DiskState *state, const char *filename, int requestedBlocks,
                OperationResult *result);
bool displayFile(const DiskState *state, const char *filename,
                 OperationResult *result);
bool deleteFile(DiskState *state, const char *filename,
                OperationResult *result);
void displayDisk(const DiskState *state);
int findFreeBlocks(const DiskState *state, int *freeBlocks, int maximum);
void displayDirectory(const DiskState *state);
void resetDisk(DiskState *state);

bool loadState(DiskState *state, const char *path);
bool saveState(const DiskState *state, const char *path);
int findFileIndex(const DiskState *state, const char *filename);
void setOperationResult(OperationResult *result, bool success,
                        const char *message);
void addStep(OperationResult *result, const char *description);

#endif
