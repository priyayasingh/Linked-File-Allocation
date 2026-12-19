"use strict";

const state = {
    disk: [],
    files: [],
    activeBlocks: [],
    visibleLinks: [],
    persistentLinks: [],
    startBlocks: [],
    lastBlocks: [],
    startBlock: null,
    simulationActive: false,
    simulationSteps: [],
    stepIndex: -1,
    timer: null,
    operationKind: null,
    operationFile: null
};

const elements = {
    diskGrid: document.querySelector("#disk-grid"),
    diskStage: document.querySelector("#disk-stage"),
    linkSvg: document.querySelector("#link-svg"),
    createForm: document.querySelector("#create-form"),
    filename: document.querySelector("#filename"),
    blockCount: document.querySelector("#block-count"),
    deleteSelect: document.querySelector("#delete-file"),
    deleteButton: document.querySelector("#delete-button"),
    resetButton: document.querySelector("#reset-button"),
    resetDialog: document.querySelector("#reset-dialog"),
    cancelReset: document.querySelector("#cancel-reset"),
    confirmReset: document.querySelector("#confirm-reset"),
    playButton: document.querySelector("#play-button"),
    pauseButton: document.querySelector("#pause-button"),
    previousButton: document.querySelector("#previous-button"),
    nextButton: document.querySelector("#next-button"),
    simulationResetButton: document.querySelector("#simulation-reset-button"),
    speedSlider: document.querySelector("#speed-slider"),
    speedLabel: document.querySelector("#speed-label"),
    currentStep: document.querySelector("#current-step"),
    totalSteps: document.querySelector("#total-steps"),
    progressBar: document.querySelector("#progress-bar"),
    progressPercent: document.querySelector("#progress-percent"),
    stepBadge: document.querySelector("#step-badge"),
    explanationTitle: document.querySelector("#explanation-title"),
    explanationText: document.querySelector("#explanation-text"),
    filesBody: document.querySelector("#files-body"),
    linkingPaths: document.querySelector("#linking-paths"),
    fileCountBadge: document.querySelector("#file-count-badge"),
    toastContainer: document.querySelector("#toast-container")
};

async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });
    const payload = await response.json().catch(() => ({
        success: false,
        message: "The server returned an unreadable response."
    }));

    if (!response.ok || payload.success === false) {
        throw new Error(payload.message || "Request failed.");
    }
    return payload;
}

function createDiskBlocks() {
    elements.diskGrid.innerHTML = "";
    for (let blockNumber = 0; blockNumber < 40; blockNumber += 1) {
        const block = document.createElement("div");
        block.className = "disk-block";
        block.dataset.block = String(blockNumber);
        block.innerHTML = `<span>${blockNumber}</span><small class="block-label">BLOCK</small>`;
        elements.diskGrid.appendChild(block);
    }
}

function renderDisk() {
    const blockElements = elements.diskGrid.querySelectorAll(".disk-block");
    blockElements.forEach((blockElement) => {
        const blockNumber = Number(blockElement.dataset.block);
        const diskBlock = state.disk.find((item) => item.block === blockNumber);
        blockElement.className = "disk-block";

        if (diskBlock?.allocated) {
            blockElement.classList.add("allocated");
        }
        if (blockNumber === state.startBlock ||
            state.startBlocks.includes(blockNumber)) {
            blockElement.classList.add("start");
        }
        if (state.lastBlocks.includes(blockNumber)) {
            blockElement.classList.add("path-end");
        }
        if (state.activeBlocks.includes(blockNumber)) {
            blockElement.classList.add("active");
        }
    });
    requestAnimationFrame(drawLinks);
}

function renderStats(payload) {
    const utilization = payload.totalBlocks
        ? Math.round((payload.allocatedBlocks / payload.totalBlocks) * 100)
        : 0;

    document.querySelector("#stat-total").textContent = payload.totalBlocks;
    document.querySelector("#stat-allocated").textContent = payload.allocatedBlocks;
    document.querySelector("#stat-free").textContent = payload.freeBlocks;
    document.querySelector("#stat-files").textContent = payload.totalFiles;
    document.querySelector("#stat-utilization").textContent = `${utilization}%`;
    document.querySelector("#util-label").textContent =
        utilization === 100 ? "FULL" : utilization > 70 ? "HIGH" : "AVAILABLE";
    document.querySelector("#util-ring").style.setProperty("--util", `${utilization * 3.6}deg`);
    document.querySelector("#disk-summary").textContent =
        `${payload.allocatedBlocks} / ${payload.totalBlocks} ALLOCATED`;
}

function renderFiles(files) {
    elements.fileCountBadge.textContent = `${files.length} ${files.length === 1 ? "FILE" : "FILES"}`;

    if (files.length === 0) {
        elements.filesBody.innerHTML =
            '<tr><td colspan="5" class="empty-row">No files have been allocated yet.</td></tr>';
        elements.linkingPaths.innerHTML =
            '<p class="empty-paths">No linked paths have been allocated yet.</p>';
        elements.deleteSelect.innerHTML = '<option value="">No files available</option>';
        elements.deleteSelect.disabled = true;
        elements.deleteButton.disabled = true;
        return;
    }

    elements.filesBody.innerHTML = files.map((file) => `
        <tr>
            <td><span class="file-name">${escapeHtml(file.name)}</span></td>
            <td><span class="monospace">${file.startBlock}</span></td>
            <td>${file.blockCount} block${file.blockCount === 1 ? "" : "s"}</td>
            <td><div class="chain">${file.blocks.map((block) => `<b>${block}</b>`).join("<span>→</span>")}<span>→</span><em>NULL</em></div></td>
            <td><span class="status-chip">ALLOCATED</span></td>
        </tr>
    `).join("");

    elements.deleteSelect.innerHTML = files
        .map((file) => `<option value="${escapeAttribute(file.name)}">${escapeHtml(file.name)}</option>`)
        .join("");
    elements.deleteSelect.disabled = false;
    elements.deleteButton.disabled = false;
    renderLinkingPaths(files);
}

function buildChain(file) {
    const chain = [file.startBlock];
    const links = new Map(file.links.map((link) => [link.from, link.to]));
    let current = file.startBlock;
    const visited = new Set();

    while (links.has(current) && !visited.has(current)) {
        visited.add(current);
        current = links.get(current);
        chain.push(current);
    }
    return chain;
}

function renderLinkingPaths(files) {
    elements.linkingPaths.innerHTML = files.map((file, fileIndex) => {
        const chain = buildChain(file);
        const nodes = chain.map((block, blockIndex) => {
            const isStart = blockIndex === 0;
            const isLast = blockIndex === chain.length - 1;
            const label = isStart && isLast
                ? "START / LAST"
                : isStart
                    ? "START"
                    : isLast
                        ? "LAST"
                        : "BLOCK";
            const arrow = blockIndex < chain.length - 1
                ? '<span class="path-arrow" aria-hidden="true">→</span>'
                : "";

            return `
                <div class="path-node-wrap">
                    <div class="path-node ${isStart ? "start" : ""} ${isLast ? "last" : ""}">
                        <small>${label}</small>
                        <b>${block}</b>
                    </div>
                    ${arrow}
                </div>
            `;
        }).join("");

        return `
            <article class="linking-path-card path-file-${fileIndex % 4}">
                <div class="path-card-heading">
                    <span class="path-file-dot"></span>
                    <strong>${escapeHtml(file.name)}</strong>
                    <small>${file.blockCount} BLOCK${file.blockCount === 1 ? "" : "S"}</small>
                </div>
                <div class="path-track" aria-label="${escapeAttribute(file.name)} linked block path">
                    ${nodes}
                    <span class="path-arrow" aria-hidden="true">→</span>
                    <div class="path-node null-node"><small>END</small><b>NULL</b></div>
                </div>
            </article>
        `;
    }).join("");
}

function applyPayload(payload) {
    state.disk = payload.disk;
    state.files = payload.files;
    state.persistentLinks = payload.files.flatMap((file, fileIndex) =>
        file.links.map((link) => ({
            from: link.from,
            to: link.to,
            fileIndex
        }))
    );
    state.startBlocks = payload.files.map((file) => file.startBlock);
    state.lastBlocks = payload.files.map((file) => file.lastBlock);
    renderStats(payload);
    renderFiles(payload.files);
    renderDisk();
}

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

function escapeAttribute(value) {
    return escapeHtml(value).replaceAll("'", "&#039;");
}

function drawLinks() {
    const svgRect = elements.linkSvg.getBoundingClientRect();
    const svgWidth = svgRect.width;
    const svgHeight = svgRect.height;
    elements.linkSvg.setAttribute("viewBox", `0 0 ${svgWidth} ${svgHeight}`);
    elements.linkSvg.innerHTML = `
        <defs>
            <marker id="arrowhead" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 Z" fill="#c084fc"></path>
            </marker>
        </defs>
    `;

    const links = state.simulationActive
        ? state.visibleLinks
        : state.persistentLinks;

    links.forEach((link) => {
        const from = link.from;
        const to = link.to;
        const fileIndex = link.fileIndex ?? 0;
        const fromElement = elements.diskGrid.querySelector(`[data-block="${from}"]`);
        const toElement = elements.diskGrid.querySelector(`[data-block="${to}"]`);
        if (!fromElement || !toElement) {
            return;
        }

        const fromRect = fromElement.getBoundingClientRect();
        const toRect = toElement.getBoundingClientRect();
        const x1 = fromRect.left + fromRect.width / 2 - svgRect.left;
        const y1 = fromRect.top + fromRect.height / 2 - svgRect.top;
        const x2 = toRect.left + toRect.width / 2 - svgRect.left;
        const y2 = toRect.top + toRect.height / 2 - svgRect.top;
        const distance = Math.hypot(x2 - x1, y2 - y1);
        const offset = Math.min(32, distance * 0.18) + fileIndex * 7;
        const directionX = distance ? (x2 - x1) / distance : 0;
        const directionY = distance ? (y2 - y1) / distance : 0;
        const startX = x1 + directionX * (fromRect.width * 0.42);
        const startY = y1 + directionY * (fromRect.height * 0.42);
        const endX = x2 - directionX * (toRect.width * 0.42);
        const endY = y2 - directionY * (toRect.height * 0.42);
        const bend = x1 === x2
            ? offset
            : (fileIndex % 2 === 0 ? 1 : -1) * offset;
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("class", `link-path path-file-${fileIndex % 4}`);
        path.setAttribute("data-from", String(from));
        path.setAttribute("data-to", String(to));
        path.setAttribute(
            "d",
            `M ${startX} ${startY} C ${startX + bend} ${startY + offset}, ${endX - bend} ${endY - offset}, ${endX} ${endY}`
        );
        elements.linkSvg.appendChild(path);
    });
}

function extractBlocks(text) {
    return [...text.matchAll(/\bBlock (\d+)\b/g)].map((match) => Number(match[1]));
}

function resetSimulationView() {
    pauseSimulation();
    state.stepIndex = -1;
    state.activeBlocks = [];
    state.visibleLinks = [];
    state.simulationActive = false;
    state.startBlock = null;
    elements.currentStep.textContent = "0";
    elements.totalSteps.textContent = String(state.simulationSteps.length);
    elements.progressBar.style.width = "0%";
    elements.progressPercent.textContent = "0%";
    elements.stepBadge.textContent = "READY";
    elements.explanationTitle.textContent = "WHAT IS HAPPENING?";
    elements.explanationText.textContent =
        state.simulationSteps.length
            ? "Press play or use the step controls to inspect the allocation process."
            : "Create a file or select an existing file to begin the linked allocation simulation.";
    renderDisk();
}

function applySimulationStep(index) {
    if (state.simulationSteps.length === 0) {
        return;
    }

    state.stepIndex = Math.max(0, Math.min(index, state.simulationSteps.length - 1));
    state.simulationActive = true;
    const text = state.simulationSteps[state.stepIndex];
    const blocks = extractBlocks(text);
    const links = state.operationFile?.links || [];
    const isDelete = state.operationKind === "delete";

    state.activeBlocks = blocks;
    state.visibleLinks = [];

    if (isDelete) {
        const visibleCount = Math.min(
            Math.max(state.stepIndex - 1, 0),
            links.length
        );
        state.visibleLinks = links.slice(0, visibleCount).map((link, linkIndex) => ({
            ...link,
            fileIndex: linkIndex
        }));
    } else {
        const visibleCount = Math.min(
            Math.max(state.stepIndex - 1, 0),
            links.length
        );
        state.visibleLinks = links.slice(0, visibleCount).map((link, linkIndex) => ({
            ...link,
            fileIndex: linkIndex
        }));
    }

    state.startBlock = isDelete ? null : state.operationFile?.startBlock ?? null;
    elements.currentStep.textContent = String(state.stepIndex + 1);
    elements.totalSteps.textContent = String(state.simulationSteps.length);
    const progress = ((state.stepIndex + 1) / state.simulationSteps.length) * 100;
    elements.progressBar.style.width = `${progress}%`;
    elements.progressPercent.textContent = `${Math.round(progress)}%`;
    elements.stepBadge.textContent = `STEP ${state.stepIndex + 1}`;
    elements.explanationTitle.textContent = "WHAT IS HAPPENING?";
    elements.explanationText.textContent = text;
    renderDisk();
}

function startSimulation(steps, kind, file = null) {
    pauseSimulation();
    state.simulationSteps = steps;
    state.operationKind = kind;
    state.operationFile = file;
    resetSimulationView();
    if (steps.length > 0) {
        applySimulationStep(0);
    }
}

function playSimulation() {
    if (state.simulationSteps.length === 0) {
        showToast("Run a file operation to create simulation steps.", true);
        return;
    }
    if (state.stepIndex >= state.simulationSteps.length - 1) {
        applySimulationStep(0);
    }
    pauseSimulation();
    const speed = Number(elements.speedSlider.value);
    state.timer = window.setInterval(() => {
        if (state.stepIndex >= state.simulationSteps.length - 1) {
            pauseSimulation();
            return;
        }
        applySimulationStep(state.stepIndex + 1);
    }, 1250 / speed);
}

function pauseSimulation() {
    if (state.timer) {
        window.clearInterval(state.timer);
        state.timer = null;
    }
}

function showToast(message, isError = false) {
    const toast = document.createElement("div");
    toast.className = `toast${isError ? " error" : ""}`;
    toast.textContent = message;
    elements.toastContainer.appendChild(toast);
    window.setTimeout(() => toast.remove(), 3800);
}

async function loadDisk() {
    try {
        const payload = await apiRequest("/api/disk");
        applyPayload(payload);
    } catch (error) {
        showToast(error.message, true);
    }
}

elements.createForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = elements.createForm.querySelector("button");
    const filename = elements.filename.value.trim();
    const blocks = Number(elements.blockCount.value);

    if (!filename) {
        showToast("Enter a filename.", true);
        return;
    }
    if (!Number.isInteger(blocks) || blocks < 1 || blocks > 40) {
        showToast("Block count must be an integer from 1 to 40.", true);
        return;
    }

    button.disabled = true;
    button.querySelector("span").textContent = "ALLOCATING...";
    try {
        const payload = await apiRequest("/api/create", {
            method: "POST",
            body: JSON.stringify({ filename, blocks })
        });
        applyPayload(payload);
        const file = payload.files.find((item) => item.name === filename);
        startSimulation(payload.operation.steps, "create", file);
        showToast(payload.operation.message);
        elements.createForm.reset();
        elements.blockCount.value = "4";
    } catch (error) {
        showToast(error.message, true);
    } finally {
        button.disabled = false;
        button.querySelector("span").textContent = "CREATE FILE";
    }
});

elements.deleteButton.addEventListener("click", async () => {
    const filename = elements.deleteSelect.value;
    if (!filename) {
        showToast("Select a file to delete.", true);
        return;
    }

    const file = state.files.find((item) => item.name === filename);
    elements.deleteButton.disabled = true;
    try {
        const payload = await apiRequest("/api/delete", {
            method: "POST",
            body: JSON.stringify({ filename })
        });
        applyPayload(payload);
        startSimulation(payload.operation.steps, "delete", file);
        showToast(payload.operation.message);
    } catch (error) {
        showToast(error.message, true);
    } finally {
        elements.deleteButton.disabled = state.files.length === 0;
    }
});

elements.resetButton.addEventListener("click", () => {
    if (typeof elements.resetDialog.showModal === "function") {
        elements.resetDialog.showModal();
    } else if (window.confirm("Reset the disk and remove all files?")) {
        resetDisk();
    }
});

elements.cancelReset.addEventListener("click", () => {
    elements.resetDialog.close();
});

elements.confirmReset.addEventListener("click", async () => {
    elements.resetDialog.close();
    await resetDisk();
});

async function resetDisk() {
    try {
        const payload = await apiRequest("/api/reset", { method: "POST" });
        applyPayload(payload);
        startSimulation(payload.operation.steps, "reset", null);
        showToast(payload.operation.message);
    } catch (error) {
        showToast(error.message, true);
    }
}

elements.playButton.addEventListener("click", playSimulation);
elements.pauseButton.addEventListener("click", pauseSimulation);
elements.previousButton.addEventListener("click", () => {
    pauseSimulation();
    applySimulationStep(state.stepIndex - 1);
});
elements.nextButton.addEventListener("click", () => {
    pauseSimulation();
    applySimulationStep(state.stepIndex + 1);
});
elements.simulationResetButton.addEventListener("click", resetSimulationView);
elements.speedSlider.addEventListener("input", () => {
    elements.speedLabel.textContent = `${Number(elements.speedSlider.value).toFixed(1)}×`;
    if (state.timer) {
        playSimulation();
    }
});

const resizeObserver = new ResizeObserver(() => requestAnimationFrame(drawLinks));
resizeObserver.observe(elements.diskStage);

createDiskBlocks();
loadDisk();
