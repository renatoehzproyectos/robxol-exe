import { PointerLockControls } from "./PointerLockControls.js";
import { Euler } from '../thirdparty/three/three.core.js';

const _euler = new Euler(0, 0, 0, 'YXZ');
const _MOUSE_SENSITIVITY = 0.002;
const _TOUCH_SENSITIVITY = 0.004;
const _PI_2 = Math.PI / 2;

export default class FlyCamera {
	/**
	 * @param {*} cam THREE.PerspectiveCamera to control
	 * @param {*} domElement The DOM element to listen for click & key events on
	 */
	constructor(cam, domElement) {
		this.cam = cam;
		this.domElement = domElement;
		this.movementSpeed = 0;
		this.horizontalMovementSpeed = 0;
		this.verticalMovementSpeed = 0;
		this.flySpeed = 5;

		// Desktop pointer lock controls
		this.controls = new PointerLockControls(this.cam, this.domElement);

		// Movement flags (shared by keyboard + joystick)
		this.moveForward = false;
		this.moveBackward = false;
		this.moveLeft = false;
		this.moveRight = false;
		this.moveUp = false;
		this.moveDown = false;

		// Touch look state
		this.touchLooking = false;
		this.lastTouchX = 0;
		this.lastTouchY = 0;
		this.touchId = null;

		// Joystick input (-1..1)
		this.joystickX = 0;
		this.joystickY = 0;
		this.joystickActive = false;

		// Detect coarse pointer / touch capability
		this.isTouchDevice = (('ontouchstart' in window) || (navigator.maxTouchPoints > 0));

		/**
		 * Locks mouse on click (desktop only)
		 */
		domElement.addEventListener('click', () => {
			if (!this.isTouchDevice) {
				this.controls.lock();
			}
		});

		/**
		 * Keyboard movement
		 */
		window.addEventListener("keydown", (e) => {
			if (!this.controls.isLocked && !this.isTouchDevice) return;
			switch (e.code) {
				case "KeyW": this.moveForward = true; break;
				case "KeyS": this.moveBackward = true; break;
				case "KeyA": this.moveLeft = true; break;
				case "KeyD": this.moveRight = true; break;
				case "KeyE": this.moveUp = true; break;
				case "KeyQ": this.moveDown = true; break;
			}
		});
		window.addEventListener("keyup", (e) => {
			switch (e.code) {
				case "KeyW": this.moveForward = false; break;
				case "KeyS": this.moveBackward = false; break;
				case "KeyA": this.moveLeft = false; break;
				case "KeyD": this.moveRight = false; break;
				case "KeyE": this.moveUp = false; break;
				case "KeyQ": this.moveDown = false; break;
			}
		});

		// ---- Touch look on the canvas ----
		domElement.addEventListener('touchstart', (e) => this.onTouchStart(e), { passive: false });
		domElement.addEventListener('touchmove', (e) => this.onTouchMove(e), { passive: false });
		domElement.addEventListener('touchend', (e) => this.onTouchEnd(e), { passive: false });
		domElement.addEventListener('touchcancel', (e) => this.onTouchEnd(e), { passive: false });

		// Also support pointer events for better compatibility
		domElement.addEventListener('pointerdown', (e) => {
			if (e.pointerType === 'touch' || e.pointerType === 'pen') {
				// handled by touch handlers primarily
			}
		});
	}

	onTouchStart(e) {
		// Only start look if this is a single finger on the canvas (not on UI overlays)
		if (e.touches.length === 1 && !this.joystickActive) {
			const t = e.touches[0];
			this.touchLooking = true;
			this.touchId = t.identifier;
			this.lastTouchX = t.clientX;
			this.lastTouchY = t.clientY;
			e.preventDefault();
		}
	}

	onTouchMove(e) {
		if (!this.touchLooking) return;
		for (let i = 0; i < e.touches.length; i++) {
			const t = e.touches[i];
			if (t.identifier === this.touchId) {
				const dx = t.clientX - this.lastTouchX;
				const dy = t.clientY - this.lastTouchY;
				this.lastTouchX = t.clientX;
				this.lastTouchY = t.clientY;

				_euler.setFromQuaternion(this.cam.quaternion);
				_euler.y -= dx * _TOUCH_SENSITIVITY;
				_euler.x -= dy * _TOUCH_SENSITIVITY;
				_euler.x = Math.max(-_PI_2 + 0.01, Math.min(_PI_2 - 0.01, _euler.x));
				this.cam.quaternion.setFromEuler(_euler);

				e.preventDefault();
				break;
			}
		}
	}

	onTouchEnd(e) {
		// If our tracking finger is gone, stop looking
		let stillTouching = false;
		for (let i = 0; i < e.touches.length; i++) {
			if (e.touches[i].identifier === this.touchId) {
				stillTouching = true;
				break;
			}
		}
		if (!stillTouching) {
			this.touchLooking = false;
			this.touchId = null;
		}
	}

	/**
	 * Called by the joystick UI to set analog movement input.
	 * @param {number} x -1 (left) .. 1 (right)
	 * @param {number} y -1 (back) .. 1 (forward)
	 */
	setJoystickInput(x, y) {
		this.joystickX = Math.max(-1, Math.min(1, x));
		this.joystickY = Math.max(-1, Math.min(1, y));
		this.joystickActive = (Math.abs(this.joystickX) > 0.05 || Math.abs(this.joystickY) > 0.05);

		// Map to discrete flags for the existing movement code, with analog strength
		this.moveForward = this.joystickY > 0.15;
		this.moveBackward = this.joystickY < -0.15;
		this.moveLeft = this.joystickX < -0.15;
		this.moveRight = this.joystickX > 0.15;
	}

	clearJoystickInput() {
		this.joystickX = 0;
		this.joystickY = 0;
		this.joystickActive = false;
		this.moveForward = false;
		this.moveBackward = false;
		this.moveLeft = false;
		this.moveRight = false;
	}

	setVertical(up, down) {
		this.moveUp = !!up;
		this.moveDown = !!down;
	}

	/**
	 * Updates this.cam position based on movement directions
	 * @param {number} dt
	 */
	update(dt) {
		// On desktop require pointer lock; on touch always allow movement
		const canMove = this.controls.isLocked || this.isTouchDevice || this.joystickActive || this.moveUp || this.moveDown;
		if (!canMove) return;

		// Analog scaling from joystick when active
		const forwardFactor = this.joystickActive ? Math.abs(this.joystickY) : 1;
		const strafeFactor = this.joystickActive ? Math.abs(this.joystickX) : 1;
		const maxSpeed = 50;

		if (this.moveForward) {
			if (this.movementSpeed < maxSpeed) {
				this.movementSpeed += this.flySpeed * forwardFactor;
			}
		} else if (this.moveBackward) {
			if (this.movementSpeed > -maxSpeed) {
				this.movementSpeed -= this.flySpeed * forwardFactor;
			}
		} else {
			if (this.movementSpeed > 0) this.movementSpeed -= this.flySpeed;
			else if (this.movementSpeed < 0) this.movementSpeed += this.flySpeed;
		}

		if (this.moveLeft) {
			if (this.horizontalMovementSpeed > -maxSpeed) {
				this.horizontalMovementSpeed -= this.flySpeed * strafeFactor;
			}
		} else if (this.moveRight) {
			if (this.horizontalMovementSpeed < maxSpeed) {
				this.horizontalMovementSpeed += this.flySpeed * strafeFactor;
			}
		} else {
			if (this.horizontalMovementSpeed > 0) this.horizontalMovementSpeed -= this.flySpeed;
			else if (this.horizontalMovementSpeed < 0) this.horizontalMovementSpeed += this.flySpeed;
		}

		if (this.moveUp) {
			if (this.verticalMovementSpeed < maxSpeed) {
				this.verticalMovementSpeed += this.flySpeed;
			}
		} else if (this.moveDown) {
			if (this.verticalMovementSpeed > -maxSpeed) {
				this.verticalMovementSpeed -= this.flySpeed;
			}
		} else {
			if (this.verticalMovementSpeed > 0) this.verticalMovementSpeed -= this.flySpeed;
			else if (this.verticalMovementSpeed < 0) this.verticalMovementSpeed += this.flySpeed;
		}

		// Clamp tiny residual speeds to zero
		if (Math.abs(this.movementSpeed) < this.flySpeed * 0.5) this.movementSpeed = 0;
		if (Math.abs(this.horizontalMovementSpeed) < this.flySpeed * 0.5) this.horizontalMovementSpeed = 0;
		if (Math.abs(this.verticalMovementSpeed) < this.flySpeed * 0.5) this.verticalMovementSpeed = 0;

		this.cam.translateX(this.horizontalMovementSpeed * dt);
		this.cam.translateY(this.verticalMovementSpeed * dt);
		this.cam.translateZ(-this.movementSpeed * dt);
	}
}
