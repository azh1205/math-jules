const fs = require('fs');
const path = require('path');

const TILE_CONNECTIONS = {
    cross: 'UDLR',
    tDown: 'DLR',
    tLeft: 'UDR',
    tUp: 'ULR',
    tRight: 'UDL',
    cornerDL: 'DL',
    cornerDR: 'DR',
    cornerUR: 'UR',
    cornerUL: 'UL',
    straightLR: 'LR',
    straightUD: 'UD',
    grass: '',
    stone: '',
};

const DELTA = {
    U: { row: -1, col: 0 },
    D: { row: 1, col: 0 },
    L: { row: 0, col: -1 },
    R: { row: 0, col: 1 },
};

const OPPOSITE = {
    U: 'D',
    D: 'U',
    L: 'R',
    R: 'L',
};

function getTileKind(connections) {
    if (!connections) return 'grass';
    const required = connections.split('');
    let bestKind = 'grass';
    let minExtra = Infinity;

    for (const [kind, conn] of Object.entries(TILE_CONNECTIONS)) {
        if (kind === 'grass' || kind === 'stone') continue;
        const provided = conn.split('');
        if (required.every(r => provided.includes(r))) {
            const extra = provided.length - required.length;
            if (extra < minExtra) {
                minExtra = extra;
                bestKind = kind;
            }
        }
    }
    return bestKind;
}

function generateLevel(id, subId) {
    let rows = 8, cols = 9;
    let numEndpoints = 1;

    if (subId <= 1) {
        numEndpoints = 1;
    } else if (subId === 2) {
        numEndpoints = 2;
    } else if (subId <= 20) {
        numEndpoints = 3;
    } else if (subId <= 30) {
        numEndpoints = 4;
    } else if (subId <= 50) {
        numEndpoints = 5;
        rows = 10; cols = 12;
    } else if (subId <= 60) {
        numEndpoints = 6;
        rows = 11; cols = 13;
    } else if (subId <= 70) {
        numEndpoints = 7;
        rows = 12; cols = 14;
    } else if (subId <= 80) {
        numEndpoints = 8;
        rows = 13; cols = 15;
    } else if (subId <= 90) {
        numEndpoints = 9;
        rows = 14; cols = 16;
    } else {
        numEndpoints = 10;
        rows = 15; cols = 18;
    }

    const map = Array.from({ length: rows }, () => Array(cols).fill('grass'));
    const connections = Array.from({ length: rows }, () => Array(cols).fill(''));

    let start, endpoints = [];

    if (subId === 1) {
        // Special case for 1-1: straight line
        start = { row: 4, col: 1 };
        const end = { row: 4, col: 7 };
        for (let c = 1; c <= 7; c++) {
            if (c < 7) connections[4][c] += 'R';
            if (c > 1) connections[4][c] += 'L';
        }
        endpoints.push(end);
    } else {
        start = { row: Math.floor(rows / 2), col: Math.floor(cols / 2) };
        for (let i = 0; i < numEndpoints; i++) {
            let curr = { ...start };
            let pathLen = 5 + Math.floor(Math.random() * 5);
            if (subId > 30) pathLen += 5;
            if (subId > 50) pathLen += 5;

            for (let j = 0; j < pathLen; j++) {
                const dirs = ['U', 'D', 'L', 'R'].sort(() => Math.random() - 0.5);
                let moved = false;
                for (const dir of dirs) {
                    const next = { row: curr.row + DELTA[dir].row, col: curr.col + DELTA[dir].col };
                    if (next.row >= 1 && next.row < rows - 1 && next.col >= 1 && next.col < cols - 1) {
                        if (!connections[curr.row][curr.col].includes(dir)) {
                            connections[curr.row][curr.col] += dir;
                        }
                        if (!connections[next.row][next.col].includes(OPPOSITE[dir])) {
                            connections[next.row][next.col] += OPPOSITE[dir];
                        }
                        curr = next;
                        moved = true;
                        break;
                    }
                }
                if (!moved) break;
            }
            endpoints.push(curr);
        }
    }

    // Convert connections to TileKind
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            if (connections[r][c]) {
                map[r][c] = getTileKind(connections[r][c]);
            }
        }
    }

    // Add some stone obstacles
    if (subId > 50) {
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                if (map[r][c] === 'grass' && Math.random() < 0.1) {
                    map[r][c] = 'stone';
                }
            }
        }
    }

    // Generate question
    let numTerms = 2;
    if (subId > 80) numTerms = 3;
    const terms = Array.from({ length: numTerms }, () => 1 + Math.floor(Math.random() * 5));
    const questionText = terms.join('+');
    const answer = terms.reduce((a, b) => a + b, 0);

    const homes = [];
    endpoints.forEach((pos, idx) => {
        const isCorrect = idx === 0;
        let label;
        if (isCorrect) {
            label = String(answer);
        } else {
            label = String(answer + (Math.random() > 0.5 ? 1 : -1) * (1 + Math.floor(Math.random() * 3)));
            if (label === String(answer)) label = String(answer + 2);
        }
        homes.push({ pos, label, correct: isCorrect });
    });

    // Handle duplicate labels in homes
    const usedLabels = new Set();
    homes.forEach(h => {
        let labelNum = parseInt(h.label);
        while (usedLabels.has(String(labelNum))) {
            labelNum++;
        }
        h.label = String(labelNum);
        usedLabels.add(h.label);
    });

    const questionObj = {
        question: questionText,
        map,
        start,
        homes
    };

    if (subId >= 51) {
        // Find a path tile for pet
        let found = false;
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                if (map[r][c] !== 'grass' && map[r][c] !== 'stone' && !homes.some(h => h.pos.row === r && h.pos.col === c) && (r !== start.row || c !== start.col)) {
                    questionObj.pet = {
                        pos: { row: r, col: c },
                        question: `What is ${1 + Math.floor(Math.random() * 4)} + ${1 + Math.floor(Math.random() * 4)}?`,
                        answers: []
                    };
                    const parts = questionObj.pet.question.split('What is ')[1].split('?')[0].split(' + ');
                    const petAns = parseInt(parts[0]) + parseInt(parts[1]);
                    questionObj.pet.answers = [
                        { label: String(petAns), correct: true },
                        { label: String(petAns + 1), correct: false },
                        { label: String(petAns - 1), correct: false }
                    ].sort(() => Math.random() - 0.5);
                    found = true;
                    break;
                }
            }
            if (found) break;
        }
    }

    return questionObj;
}

const questions = [];
for (let i = 1; i <= 100; i++) {
    questions.push(generateLevel(1, i));
}

const level1 = {
    id: 1,
    title: "Level 1",
    questions
};

fs.writeFileSync(path.join(__dirname, '../levels/1.json'), JSON.stringify(level1, null, 2));
console.log("Generated 100 levels for Level 1");
