#include "allocation.h"

#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void printJsonString(const char *text) {
    const unsigned char *cursor = (const unsigned char *)text;

    putchar('"');
    while (*cursor != '\0') {
        switch (*cursor) {
            case '"':
                fputs("\\\"", stdout);
                break;
            case '\\':
                fputs("\\\\", stdout);
                break;
            case '\b':
                fputs("\\b", stdout);
                break;
            case '\f':
                fputs("\\f", stdout);
                break;
            case '\n':
                fputs("\\n", stdout);
                break;
            case '\r':
                fputs("\\r", stdout);
                break;
            case '\t':
                fputs("\\t", stdout);
                break;
            default:
                if (*cursor < 0x20) {
                    printf("\\u%04x", *cursor);
                } else {
                    putchar(*cursor);
                }
        }
        cursor++;
    }
    putchar('"');
}

static void printState(const DiskState *state) {
    int index;

    /* Emit the complete disk snapshot consumed by Flask and the browser. */
    printf("\"disk\":[");
    for (index = 0; index < DISK_SIZE; index++) {
        if (index > 0) {
            putchar(',');
        }
        printf("{\"block\":%d,\"allocated\":%s,\"next\":%d}",
               state->disk[index].blockNumber,
               state->disk[index].allocated ? "true" : "false",
               state->disk[index].nextBlock);
    }

    printf("],\"files\":[");
    for (index = 0; index < state->fileCount; index++) {
        int blockIndex;
        const FileEntry *file = &state->files[index];

        if (index > 0) {
            putchar(',');
        }
        printf("{\"name\":");
        printJsonString(file->name);
        printf(",\"blockCount\":%d,\"startBlock\":%d,\"blocks\":[",
               file->blockCount, file->startBlock);
        for (blockIndex = 0; blockIndex < file->blockCount; blockIndex++) {
            if (blockIndex > 0) {
                putchar(',');
            }
            printf("%d", file->blocks[blockIndex]);
        }
        printf("],\"links\":[");
        {
            int linkIndex = 0;
            for (blockIndex = 0; blockIndex < file->blockCount; blockIndex++) {
                int blockNumber = file->blocks[blockIndex];
                int nextBlock = state->disk[blockNumber].nextBlock;

                if (nextBlock >= 0) {
                    if (linkIndex > 0) {
                        putchar(',');
                    }
                    printf("{\"from\":%d,\"to\":%d}", blockNumber, nextBlock);
                    linkIndex++;
                }
            }
        }
        printf("],\"lastBlock\":%d}", file->blocks[file->blockCount - 1]);
    }
    printf("],\"totalBlocks\":%d,\"allocatedBlocks\":", DISK_SIZE);

    {
        int allocated = 0;
        for (index = 0; index < DISK_SIZE; index++) {
            if (state->disk[index].allocated) {
                allocated++;
            }
        }
        printf("%d,\"freeBlocks\":%d,\"totalFiles\":%d",
               allocated, DISK_SIZE - allocated, state->fileCount);
    }
}

static void printOperation(const OperationResult *result) {
    int index;

    printf("\"operation\":{\"success\":%s,\"message\":",
           result->success ? "true" : "false");
    printJsonString(result->message);
    printf(",\"steps\":[");
    for (index = 0; index < result->steps.count; index++) {
        if (index > 0) {
            putchar(',');
        }
        printJsonString(result->steps.descriptions[index]);
    }
    printf("]}");
}

static int parsePositiveInteger(const char *text, int *value) {
    char *end = NULL;
    long parsed;

    errno = 0;
    parsed = strtol(text, &end, 10);
    if (errno != 0 || end == text || *end != '\0' || parsed < 1 ||
        parsed > DISK_SIZE) {
        return 0;
    }
    *value = (int)parsed;
    return 1;
}

static void printError(const char *message) {
    printf("{\"success\":false,\"message\":");
    printJsonString(message);
    printf(",\"operation\":{\"success\":false,\"message\":");
    printJsonString(message);
    printf(",\"steps\":[]}}\n");
}

int main(int argc, char *argv[]) {
    DiskState state;
    OperationResult result;
    const char *statePath;
    const char *command;
    bool changed = false;
    bool operationSucceeded = false;

    if (argc < 3) {
        printError("Usage: allocation <state-file> <get|create|delete|reset> [arguments]");
        return 2;
    }

    statePath = argv[1];
    command = argv[2];
    if (!loadState(&state, statePath)) {
        printError("Unable to read the persistent disk state.");
        return 2;
    }

    if (strcmp(command, "get") == 0) {
        operationSucceeded = true;
        setOperationResult(&result, true, "Disk state loaded.");
    } else if (strcmp(command, "create") == 0) {
        int blocks;

        if (argc != 5 || !parsePositiveInteger(argv[4], &blocks)) {
            printError("Create requires a valid filename and block count.");
            return 2;
        }
        operationSucceeded = createFile(&state, argv[3], blocks, &result);
        changed = operationSucceeded;
    } else if (strcmp(command, "delete") == 0) {
        if (argc != 4) {
            printError("Delete requires a filename.");
            return 2;
        }
        operationSucceeded = deleteFile(&state, argv[3], &result);
        changed = operationSucceeded;
    } else if (strcmp(command, "reset") == 0) {
        resetDisk(&state);
        setOperationResult(&result, true, "Disk reset successfully.");
        addStep(&result, "All allocated blocks have been released.");
        addStep(&result, "Every disk block is now free.");
        operationSucceeded = true;
        changed = true;
    } else {
        printError("Unknown command.");
        return 2;
    }

    if (changed && !saveState(&state, statePath)) {
        printError("Unable to save the persistent disk state.");
        return 2;
    }

    printf("{\"success\":%s,", operationSucceeded ? "true" : "false");
    printOperation(&result);
    printf(",");
    printState(&state);
    printf("}\n");
    return operationSucceeded ? 0 : 1;
}
