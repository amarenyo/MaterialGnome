const AXIS_THRESHOLD = 16;
const STEP = 88;
const HYSTERESIS = 8;

// Match GNOME's axis decision so that a vertical overview swipe can pass through.
export class AppSwipe {
    #offset = 0;
    #state = 'ignored';
    #horizontal;
    #vertical;

    get claimed() {
        return this.#state === 'horizontal';
    }

    begin(fingers, _timestampMs) {
        this.#horizontal = 0;
        this.#vertical = 0;
        this.#offset = 0;
        this.#state = fingers === 3 ? 'pending' : 'ignored';
    }

    update(dx, dy, _timestampMs) {
        if (this.#state === 'ignored')
            return null;

        this.#horizontal += dx;
        this.#vertical += dy;

        if (this.#state === 'pending') {
            if (Math.hypot(this.#horizontal, this.#vertical) < AXIS_THRESHOLD)
                return null;

            if (Math.abs(this.#horizontal) <= Math.abs(this.#vertical)) {
                this.#state = 'ignored';
                return null;
            }

            this.#state = 'horizontal';
            this.#offset = Math.sign(this.#horizontal);
        }

        // Keep the current highlight through small reversals near a boundary.
        const sign = Math.sign(this.#horizontal);
        const distance = Math.abs(this.#horizontal);
        const previous = sign === Math.sign(this.#offset) ? Math.abs(this.#offset) : 0;
        const threshold = AXIS_THRESHOLD + previous * STEP;
        if (!previous || distance >= threshold || distance < threshold - STEP - HYSTERESIS) {
            const steps = 1 + Math.floor((distance - AXIS_THRESHOLD) / STEP);
            this.#offset = sign * Math.max(steps, 0);
        }
        return this.#offset;
    }

    end(_timestampMs, cancelled) {
        const offset = this.claimed && !cancelled ? this.#offset : 0;
        this.#state = 'ignored';
        return offset;
    }
}
