class SnakeGame {
    constructor() {
        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.gameContainer = document.querySelector('.game-container');

        this.gridSize = 20;
        this.tileCount = this.canvas.width / this.gridSize;

        this.difficulty = 'medium';
        this.settings = this.getDifficultySettings();

        this.snake = [{ x: 10, y: 10 }];
        this.food = this.generateFood();
        this.obstacles = [];
        this.obstacleMode = false;

        this.score = 0;
        this.displayedScore = 0;
        this.highScore = Number(localStorage.getItem('snakeHighScore')) || 0;
        this.foodsEaten = 0;
        this.comboMultiplier = 1;
        this.maxCombo = 5;
        this.maxComboAchieved = 1;
        this.comboWindowMs = 2600;
        this.lastFoodAt = 0;

        this.gameRunning = false;
        this.gamePaused = false;
        this.gameLoopId = null;
        this.gameSpeed = this.settings.baseSpeed;

        this.direction = { x: 1, y: 0 };
        this.inputQueue = [];

        this.turnAngle = 0;
        this.targetTurnAngle = 0;

        this.scoreAnimFrameId = null;

        this.audioContext = null;
        this.masterGain = null;
        this.ambientGain = null;
        this.ambientOscA = null;
        this.ambientOscB = null;
        this.audioUnlocked = false;

        this.initializeUI();
        this.setupEventListeners();
        this.draw();
    }

    getDifficultySettings() {
        const presets = {
            easy: { baseSpeed: 110, minSpeed: 70, speedRamp: 1.0, obstacleStart: 10 },
            medium: { baseSpeed: 90, minSpeed: 45, speedRamp: 1.5, obstacleStart: 8 },
            hard: { baseSpeed: 70, minSpeed: 32, speedRamp: 2.1, obstacleStart: 7 },
            extreme: { baseSpeed: 55, minSpeed: 24, speedRamp: 2.8, obstacleStart: 6 }
        };

        return presets[this.difficulty] || presets.medium;
    }

    initializeUI() {
        document.getElementById('highScore').textContent = this.highScore;
        document.getElementById('snakeLength').textContent = this.snake.length;
        document.getElementById('foodsEaten').textContent = this.foodsEaten;
        document.getElementById('obstacleCount').textContent = this.obstacles.length;
        this.updateModeBadge();
        this.updateComboUI();
        this.animateScoreTo(this.score, true);
        this.updateSpeedDisplay();
        this.updateGameStatus('Ready');
    }

    setupEventListeners() {
        document.getElementById('startBtn').addEventListener('click', () => this.start());
        document.getElementById('pauseBtn').addEventListener('click', () => this.togglePause());
        document.getElementById('restartBtn').addEventListener('click', () => this.restart());
        document.getElementById('resetBtn').addEventListener('click', () => this.resetScore());

        document.addEventListener('keydown', (event) => this.handleKeyPress(event));

        document.querySelectorAll('.diff-btn').forEach((btn) => {
            btn.addEventListener('click', (event) => this.changeDifficulty(event.target.dataset.level));
        });

        this.setupTouchControls();

        // User gesture handler to unlock browser audio policies.
        ['pointerdown', 'keydown', 'touchstart'].forEach((eventName) => {
            document.addEventListener(eventName, () => this.ensureAudioReady(), { passive: true });
        });
    }

    setupTouchControls() {
        let touchStartX = 0;
        let touchStartY = 0;

        document.addEventListener('touchstart', (event) => {
            touchStartX = event.touches[0].clientX;
            touchStartY = event.touches[0].clientY;
        });

        document.addEventListener('touchend', (event) => {
            const touchEndX = event.changedTouches[0].clientX;
            const touchEndY = event.changedTouches[0].clientY;
            this.handleSwipe(touchStartX, touchStartY, touchEndX, touchEndY);
        });
    }

    handleSwipe(startX, startY, endX, endY) {
        const diffX = endX - startX;
        const diffY = endY - startY;
        const threshold = 50;

        if (Math.abs(diffX) > Math.abs(diffY)) {
            if (diffX > threshold && this.direction.x === 0) {
                this.inputQueue.push({ x: 1, y: 0 });
            } else if (diffX < -threshold && this.direction.x === 0) {
                this.inputQueue.push({ x: -1, y: 0 });
            }
            return;
        }

        if (diffY > threshold && this.direction.y === 0) {
            this.inputQueue.push({ x: 0, y: 1 });
        } else if (diffY < -threshold && this.direction.y === 0) {
            this.inputQueue.push({ x: 0, y: -1 });
        }
    }

    handleKeyPress(event) {
        if (!this.gameRunning && event.code === 'Space') {
            event.preventDefault();
            this.start();
            return;
        }

        if (event.code === 'Space') {
            event.preventDefault();
            this.togglePause();
            return;
        }

        if (event.code === 'KeyR') {
            this.restart();
            return;
        }

        const keyMap = {
            ArrowUp: { x: 0, y: -1 },
            ArrowDown: { x: 0, y: 1 },
            ArrowLeft: { x: -1, y: 0 },
            ArrowRight: { x: 1, y: 0 },
            KeyW: { x: 0, y: -1 },
            KeyS: { x: 0, y: 1 },
            KeyA: { x: -1, y: 0 },
            KeyD: { x: 1, y: 0 }
        };

        const newDirection = keyMap[event.code];
        if (!newDirection) {
            return;
        }

        event.preventDefault();

        if (this.direction.x + newDirection.x !== 0 || this.direction.y + newDirection.y !== 0) {
            this.inputQueue.push(newDirection);
        }
    }

    changeDifficulty(level) {
        this.difficulty = level;
        this.settings = this.getDifficultySettings();

        document.querySelectorAll('.diff-btn').forEach((btn) => {
            btn.classList.remove('active');
        });
        document.querySelector(`[data-level="${level}"]`).classList.add('active');

        const dynamicReduction = Math.max(0, this.foodsEaten * this.settings.speedRamp);
        this.gameSpeed = Math.max(this.settings.minSpeed, this.settings.baseSpeed - dynamicReduction);

        this.updateSpeedDisplay();
        this.showNotification(`Difficulty set to ${level.toUpperCase()}`);

        if (this.gameRunning && !this.gamePaused) {
            this.startGameLoop();
        }
    }

    generateFood() {
        let food;
        let invalidPlacement;

        do {
            food = {
                x: Math.floor(Math.random() * this.tileCount),
                y: Math.floor(Math.random() * this.tileCount)
            };

            invalidPlacement = this.snake.some((segment) => segment.x === food.x && segment.y === food.y)
                || this.obstacles.some((obstacle) => obstacle.x === food.x && obstacle.y === food.y);
        } while (invalidPlacement);

        return food;
    }

    generateObstacle() {
        let obstacle;
        let invalidPlacement;

        do {
            obstacle = {
                x: Math.floor(Math.random() * this.tileCount),
                y: Math.floor(Math.random() * this.tileCount)
            };

            invalidPlacement = this.snake.some((segment) => segment.x === obstacle.x && segment.y === obstacle.y)
                || this.obstacles.some((item) => item.x === obstacle.x && item.y === obstacle.y)
                || (this.food.x === obstacle.x && this.food.y === obstacle.y);
        } while (invalidPlacement);

        return obstacle;
    }

    ensureAudioReady() {
        if (this.audioUnlocked) {
            return;
        }

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) {
            return;
        }

        this.audioContext = new AudioCtx();
        this.masterGain = this.audioContext.createGain();
        this.masterGain.gain.value = 0.22;
        this.masterGain.connect(this.audioContext.destination);

        this.ambientGain = this.audioContext.createGain();
        this.ambientGain.gain.value = 0;
        this.ambientGain.connect(this.masterGain);

        this.ambientOscA = this.audioContext.createOscillator();
        this.ambientOscA.type = 'triangle';
        this.ambientOscA.frequency.value = 110;
        this.ambientOscA.connect(this.ambientGain);

        this.ambientOscB = this.audioContext.createOscillator();
        this.ambientOscB.type = 'sine';
        this.ambientOscB.frequency.value = 73.42;
        this.ambientOscB.connect(this.ambientGain);

        this.ambientOscA.start();
        this.ambientOscB.start();

        this.audioUnlocked = true;
    }

    setAmbientEnabled(enabled) {
        if (!this.audioUnlocked || !this.audioContext || !this.ambientGain) {
            return;
        }

        const now = this.audioContext.currentTime;
        this.ambientGain.gain.cancelScheduledValues(now);
        this.ambientGain.gain.linearRampToValueAtTime(enabled ? 0.06 : 0, now + 0.2);
    }

    playTone(startFrequency, endFrequency, duration = 0.12, type = 'square', volume = 0.08) {
        if (!this.audioUnlocked || !this.audioContext || !this.masterGain) {
            return;
        }

        const osc = this.audioContext.createOscillator();
        const gain = this.audioContext.createGain();
        const now = this.audioContext.currentTime;

        osc.type = type;
        osc.frequency.setValueAtTime(startFrequency, now);
        osc.frequency.exponentialRampToValueAtTime(Math.max(endFrequency, 1), now + duration);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(volume, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

        osc.connect(gain);
        gain.connect(this.masterGain);

        osc.start(now);
        osc.stop(now + duration + 0.02);
    }

    playEatSound() {
        this.playTone(640, 920, 0.1, 'triangle', 0.09);
    }

    playGameOverSound() {
        this.playTone(420, 180, 0.24, 'sawtooth', 0.11);
        this.playTone(220, 120, 0.33, 'triangle', 0.08);
    }

    start() {
        if (this.gameRunning) {
            return;
        }

        this.ensureAudioReady();

        this.gameRunning = true;
        this.gamePaused = false;

        document.getElementById('overlay').classList.add('hidden');
        document.getElementById('pauseBtn').textContent = 'PAUSE';

        this.updateGameStatus('Playing');
        this.setAmbientEnabled(true);
        this.startGameLoop();
    }

    startGameLoop() {
        if (this.gameLoopId) {
            clearInterval(this.gameLoopId);
        }

        this.gameLoopId = setInterval(() => {
            if (this.gamePaused) {
                return;
            }

            this.update();
            this.draw();
        }, this.gameSpeed);
    }

    togglePause() {
        if (!this.gameRunning) {
            return;
        }

        this.gamePaused = !this.gamePaused;
        document.getElementById('pauseBtn').textContent = this.gamePaused ? 'RESUME' : 'PAUSE';

        this.updateGameStatus(this.gamePaused ? 'Paused' : 'Playing');
        this.setAmbientEnabled(!this.gamePaused && this.gameRunning);
    }

    update() {
        if (this.inputQueue.length > 0) {
            this.direction = this.inputQueue.shift();
            this.targetTurnAngle = Math.atan2(this.direction.y, this.direction.x);
        }

        const head = this.snake[0];
        const newHead = {
            x: (head.x + this.direction.x + this.tileCount) % this.tileCount,
            y: (head.y + this.direction.y + this.tileCount) % this.tileCount
        };

        const collidedWithSelf = this.snake.some((segment) => segment.x === newHead.x && segment.y === newHead.y);
        const collidedWithObstacle = this.obstacles.some((obstacle) => obstacle.x === newHead.x && obstacle.y === newHead.y);

        if (collidedWithSelf || collidedWithObstacle) {
            this.gameOver();
            return;
        }

        this.snake.unshift(newHead);

        if (newHead.x === this.food.x && newHead.y === this.food.y) {
            this.handleFoodEaten();
        } else {
            this.snake.pop();
            this.updateComboByTimeout();
        }

        this.turnAngle += (this.targetTurnAngle - this.turnAngle) * 0.35;

        if (this.score > this.highScore) {
            this.highScore = this.score;
            document.getElementById('highScore').textContent = this.highScore;
            localStorage.setItem('snakeHighScore', String(this.highScore));
        }
    }

    handleFoodEaten() {
        const now = Date.now();
        const inComboWindow = now - this.lastFoodAt <= this.comboWindowMs;

        this.comboMultiplier = inComboWindow
            ? Math.min(this.comboMultiplier + 1, this.maxCombo)
            : 1;

        this.lastFoodAt = now;

        const scoreGain = 10 * this.comboMultiplier;
        this.score += scoreGain;
        this.foodsEaten += 1;
        this.maxComboAchieved = Math.max(this.maxComboAchieved, this.comboMultiplier);

        document.getElementById('foodsEaten').textContent = this.foodsEaten;
        document.getElementById('snakeLength').textContent = this.snake.length;

        this.animateScoreTo(this.score);
        this.updateComboUI();
        this.playEatSound();

        this.food = this.generateFood();
        this.updateDifficultyCurve();

        if (this.comboMultiplier > 1) {
            this.showNotification(`Combo x${this.comboMultiplier}  +${scoreGain}`);
        }
    }

    updateComboByTimeout() {
        if (this.comboMultiplier <= 1) {
            return;
        }

        if (Date.now() - this.lastFoodAt > this.comboWindowMs) {
            this.comboMultiplier = 1;
            this.updateComboUI();
        }
    }

    updateDifficultyCurve() {
        const oldSpeed = this.gameSpeed;
        const dynamicReduction = this.foodsEaten * this.settings.speedRamp;
        this.gameSpeed = Math.max(this.settings.minSpeed, this.settings.baseSpeed - dynamicReduction);

        if (this.gameSpeed !== oldSpeed) {
            this.updateSpeedDisplay();
            if (this.gameRunning && !this.gamePaused) {
                this.startGameLoop();
            }
        }

        if (!this.obstacleMode && this.foodsEaten >= this.settings.obstacleStart) {
            this.obstacleMode = true;
            this.obstacles.push(this.generateObstacle());
            this.obstacles.push(this.generateObstacle());
            this.updateModeBadge();
            this.showNotification('Obstacle mode activated!');
        }

        if (this.obstacleMode && this.foodsEaten % 4 === 0) {
            const maxObstacles = Math.floor((this.tileCount * this.tileCount) * 0.08);
            if (this.obstacles.length < maxObstacles) {
                this.obstacles.push(this.generateObstacle());
                this.showNotification('New obstacle spawned');
            }
        }

        document.getElementById('obstacleCount').textContent = this.obstacles.length;
    }

    animateScoreTo(targetScore, immediate = false) {
        const scoreEl = document.getElementById('score');

        if (immediate) {
            this.displayedScore = targetScore;
            scoreEl.textContent = String(targetScore);
            return;
        }

        if (this.scoreAnimFrameId) {
            cancelAnimationFrame(this.scoreAnimFrameId);
        }

        scoreEl.classList.remove('score-pop');
        void scoreEl.offsetWidth;
        scoreEl.classList.add('score-pop');

        const start = this.displayedScore;
        const delta = targetScore - start;
        const duration = 260;
        const startTime = performance.now();

        const step = (timestamp) => {
            const elapsed = timestamp - startTime;
            const progress = Math.min(elapsed / duration, 1);
            const eased = 1 - Math.pow(1 - progress, 3);

            this.displayedScore = Math.round(start + (delta * eased));
            scoreEl.textContent = String(this.displayedScore);

            if (progress < 1) {
                this.scoreAnimFrameId = requestAnimationFrame(step);
            }
        };

        this.scoreAnimFrameId = requestAnimationFrame(step);
    }

    updateComboUI() {
        const comboEl = document.getElementById('comboValue');
        const comboBadge = document.getElementById('comboBadge');

        comboEl.textContent = `x${this.comboMultiplier}`;

        if (this.comboMultiplier > 1) {
            comboBadge.textContent = `COMBO x${this.comboMultiplier}`;
            comboBadge.classList.remove('combo-hidden');
            comboBadge.classList.remove('combo-pop');
            void comboBadge.offsetWidth;
            comboBadge.classList.add('combo-pop');
            return;
        }

        comboBadge.classList.add('combo-hidden');
        comboBadge.textContent = 'COMBO x1';
    }

    updateSpeedDisplay() {
        const cellsPerSecond = 1000 / this.gameSpeed;
        document.getElementById('speed').textContent = cellsPerSecond.toFixed(1);
    }

    updateModeBadge() {
        const modeBadge = document.getElementById('modeBadge');
        modeBadge.textContent = this.obstacleMode ? 'Obstacle Mode' : 'Classic Mode';
    }

    draw() {
        this.ctx.fillStyle = '#000';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        this.drawGrid();
        this.drawObstacles();
        this.drawSnake();
        this.drawFood();
    }

    drawGrid() {
        this.ctx.strokeStyle = 'rgba(100, 150, 200, 0.1)';
        this.ctx.lineWidth = 0.5;

        for (let i = 0; i <= this.tileCount; i += 1) {
            const pos = i * this.gridSize;
            this.ctx.beginPath();
            this.ctx.moveTo(pos, 0);
            this.ctx.lineTo(pos, this.canvas.height);
            this.ctx.stroke();

            this.ctx.beginPath();
            this.ctx.moveTo(0, pos);
            this.ctx.lineTo(this.canvas.width, pos);
            this.ctx.stroke();
        }
    }

    drawObstacles() {
        this.obstacles.forEach((obstacle, index) => {
            const x = obstacle.x * this.gridSize;
            const y = obstacle.y * this.gridSize;

            this.ctx.fillStyle = `hsl(${210 + ((index * 13) % 40)}, 70%, 45%)`;
            this.ctx.beginPath();
            this.ctx.moveTo(x + this.gridSize / 2, y + 2);
            this.ctx.lineTo(x + this.gridSize - 2, y + this.gridSize / 2);
            this.ctx.lineTo(x + this.gridSize / 2, y + this.gridSize - 2);
            this.ctx.lineTo(x + 2, y + this.gridSize / 2);
            this.ctx.closePath();
            this.ctx.fill();

            this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
            this.ctx.lineWidth = 1;
            this.ctx.stroke();
        });
    }

    drawSnake() {
        this.snake.forEach((segment, index) => {
            if (index === 0) {
                this.drawHead(segment);
                return;
            }

            const hue = (index / this.snake.length) * 60;
            this.ctx.fillStyle = `hsl(${120 + hue}, 100%, 50%)`;
            this.ctx.fillRect(
                segment.x * this.gridSize + 1,
                segment.y * this.gridSize + 1,
                this.gridSize - 2,
                this.gridSize - 2
            );

            this.ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
            this.ctx.fillRect(
                segment.x * this.gridSize + 2,
                segment.y * this.gridSize + 2,
                this.gridSize - 5,
                3
            );
        });
    }

    drawHead(head) {
        const x = head.x * this.gridSize;
        const y = head.y * this.gridSize;
        const centerX = x + this.gridSize / 2;
        const centerY = y + this.gridSize / 2;

        const gradient = this.ctx.createRadialGradient(
            centerX,
            centerY,
            1,
            centerX,
            centerY,
            this.gridSize
        );

        gradient.addColorStop(0, '#00ff88');
        gradient.addColorStop(0.7, '#00cf5f');
        gradient.addColorStop(1, '#067130');

        this.ctx.fillStyle = gradient;
        this.ctx.beginPath();
        this.ctx.arc(centerX, centerY, this.gridSize / 2 - 1, 0, Math.PI * 2);
        this.ctx.fill();

        this.drawEyes(centerX, centerY);
    }

    drawEyes(centerX, centerY) {
        this.ctx.fillStyle = '#0a0a0a';

        const eyeOffsetForward = 5;
        const eyeOffsetSide = 3;

        const angle = this.turnAngle;
        const forwardX = Math.cos(angle);
        const forwardY = Math.sin(angle);
        const sideX = -Math.sin(angle);
        const sideY = Math.cos(angle);

        const leftEyeX = centerX + (forwardX * eyeOffsetForward) + (sideX * eyeOffsetSide);
        const leftEyeY = centerY + (forwardY * eyeOffsetForward) + (sideY * eyeOffsetSide);
        const rightEyeX = centerX + (forwardX * eyeOffsetForward) - (sideX * eyeOffsetSide);
        const rightEyeY = centerY + (forwardY * eyeOffsetForward) - (sideY * eyeOffsetSide);

        this.ctx.beginPath();
        this.ctx.arc(leftEyeX, leftEyeY, 2, 0, Math.PI * 2);
        this.ctx.fill();

        this.ctx.beginPath();
        this.ctx.arc(rightEyeX, rightEyeY, 2, 0, Math.PI * 2);
        this.ctx.fill();
    }

    drawFood() {
        const x = this.food.x * this.gridSize;
        const y = this.food.y * this.gridSize;
        const centerX = x + this.gridSize / 2;
        const centerY = y + this.gridSize / 2;

        const pulse = Math.sin(Date.now() / 180) * 0.28 + 0.72;
        const size = (this.gridSize / 2 - 2) * pulse;

        this.ctx.fillStyle = 'rgba(255, 100, 100, 0.3)';
        this.ctx.beginPath();
        this.ctx.arc(centerX, centerY, size + 3, 0, Math.PI * 2);
        this.ctx.fill();

        const gradient = this.ctx.createRadialGradient(
            centerX - 2,
            centerY - 2,
            0,
            centerX,
            centerY,
            size
        );

        gradient.addColorStop(0, '#ff9d6c');
        gradient.addColorStop(0.65, '#ff4628');
        gradient.addColorStop(1, '#d51900');

        this.ctx.fillStyle = gradient;
        this.ctx.beginPath();
        this.ctx.arc(centerX, centerY, size, 0, Math.PI * 2);
        this.ctx.fill();

        this.ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        this.ctx.beginPath();
        this.ctx.arc(centerX - size / 3, centerY - size / 3, size / 3, 0, Math.PI * 2);
        this.ctx.fill();
    }

    gameOver() {
        this.gameRunning = false;
        this.setAmbientEnabled(false);

        if (this.gameLoopId) {
            clearInterval(this.gameLoopId);
        }

        this.triggerHitEffect();
        this.playGameOverSound();
        this.updateGameStatus('Game Over');

        const overlay = document.getElementById('overlay');
        const overlayTitle = document.getElementById('overlayTitle');
        const overlayText = document.getElementById('overlayText');
        const startBtn = document.getElementById('startBtn');

        overlayTitle.textContent = 'GAME OVER';
        overlayText.innerHTML = `
            <p>Final Score: <strong>${this.score}</strong></p>
            <p>High Score: <strong>${this.highScore}</strong></p>
            <p>Foods Eaten: <strong>${this.foodsEaten}</strong></p>
            <p>Max Combo: <strong>x${this.maxComboAchieved}</strong></p>
            <p style="margin-top: 15px; font-size: 0.9em;">Press SPACE or click restart to run again</p>
        `;
        startBtn.textContent = 'PLAY AGAIN';

        overlay.classList.remove('hidden');
        document.getElementById('pauseBtn').textContent = 'PAUSE';
    }

    restart() {
        if (this.gameLoopId) {
            clearInterval(this.gameLoopId);
        }

        if (this.scoreAnimFrameId) {
            cancelAnimationFrame(this.scoreAnimFrameId);
        }

        this.snake = [{ x: 10, y: 10 }];
        this.obstacles = [];
        this.obstacleMode = false;
        this.food = this.generateFood();

        this.score = 0;
        this.displayedScore = 0;
        this.foodsEaten = 0;
        this.comboMultiplier = 1;
        this.maxComboAchieved = 1;
        this.lastFoodAt = 0;

        this.direction = { x: 1, y: 0 };
        this.inputQueue = [];
        this.turnAngle = 0;
        this.targetTurnAngle = 0;

        this.gamePaused = false;
        this.gameRunning = false;
        this.settings = this.getDifficultySettings();
        this.gameSpeed = this.settings.baseSpeed;

        document.getElementById('foodsEaten').textContent = this.foodsEaten;
        document.getElementById('snakeLength').textContent = this.snake.length;
        document.getElementById('obstacleCount').textContent = this.obstacles.length;

        this.updateModeBadge();
        this.updateComboUI();
        this.animateScoreTo(this.score, true);
        this.updateSpeedDisplay();

        const overlayTitle = document.getElementById('overlayTitle');
        const overlayText = document.getElementById('overlayText');
        const startBtn = document.getElementById('startBtn');

        overlayTitle.textContent = 'Ready to Play?';
        overlayText.textContent = 'Press SPACE or click START to begin';
        startBtn.textContent = 'START GAME';

        this.draw();
        this.start();
    }

    resetScore() {
        if (!confirm('Are you sure you want to reset the high score?')) {
            return;
        }

        this.highScore = 0;
        localStorage.removeItem('snakeHighScore');
        document.getElementById('highScore').textContent = this.highScore;
        this.showNotification('High score reset');
    }

    updateGameStatus(status) {
        document.getElementById('gameStatus').textContent = status;
    }

    triggerHitEffect() {
        this.gameContainer.classList.remove('shake');
        this.gameContainer.classList.remove('hit-flash');

        void this.gameContainer.offsetWidth;

        this.gameContainer.classList.add('shake');
        this.gameContainer.classList.add('hit-flash');

        setTimeout(() => {
            this.gameContainer.classList.remove('shake');
            this.gameContainer.classList.remove('hit-flash');
        }, 380);
    }

    showNotification(message) {
        const notification = document.createElement('div');
        notification.textContent = message;
        notification.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 15px 25px;
            border-radius: 10px;
            font-weight: bold;
            animation: slideIn 0.5s ease-out;
            z-index: 1000;
            box-shadow: 0 5px 15px rgba(0, 0, 0, 0.3);
        `;

        document.body.appendChild(notification);

        setTimeout(() => {
            notification.style.animation = 'slideOut 0.5s ease-out forwards';
            setTimeout(() => notification.remove(), 500);
        }, 2200);
    }
}

const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from {
            transform: translateX(400px);
            opacity: 0;
        }
        to {
            transform: translateX(0);
            opacity: 1;
        }
    }

    @keyframes slideOut {
        to {
            transform: translateX(400px);
            opacity: 0;
        }
    }
`;
document.head.appendChild(style);

document.addEventListener('DOMContentLoaded', () => {
    new SnakeGame();
});
