const TAU = 2 * Math.PI;

function blend(from, to, cutoff, seconds) {
    const weight = -Math.expm1(-TAU * cutoff * seconds);
    return from + (to - from) * weight;
}

// One Euro filter. Speed raises the position cutoff during deliberate movement.
export class AdaptiveFilter {
    #minimumCutoff;
    #speedCoefficient;
    #derivativeCutoff;
    #rawValue;
    #value;
    #velocity = 0;
    #timestamp;

    constructor({minimumCutoff = 5, speedCoefficient = 0.05, derivativeCutoff = 8} = {}) {
        if (!Number.isFinite(minimumCutoff) || minimumCutoff <= 0 ||
            !Number.isFinite(speedCoefficient) || speedCoefficient < 0 ||
            !Number.isFinite(derivativeCutoff) || derivativeCutoff <= 0) {
            throw new RangeError('Cutoffs must be positive and the speed coefficient nonnegative');
        }
        this.#minimumCutoff = minimumCutoff;
        this.#speedCoefficient = speedCoefficient;
        this.#derivativeCutoff = derivativeCutoff;
    }

    reset(value, timestampMs) {
        if (!Number.isFinite(value) || !Number.isFinite(timestampMs))
            throw new RangeError('Tracking value and timestamp must be finite');
        this.#rawValue = value;
        this.#value = value;
        this.#timestamp = timestampMs;
        this.#velocity = 0;
    }

    sample(value, timestampMs) {
        if (!Number.isFinite(value) || !Number.isFinite(timestampMs))
            throw new RangeError('Tracking value and timestamp must be finite');
        if (this.#timestamp === undefined) {
            this.reset(value, timestampMs);
            return true;
        }

        const seconds = (timestampMs - this.#timestamp) / 1000;
        if (seconds <= 0)
            return false;

        const speed = (value - this.#rawValue) / seconds;
        this.#velocity = blend(this.#velocity, speed, this.#derivativeCutoff, seconds);
        const cutoff = this.#minimumCutoff + this.#speedCoefficient * Math.abs(this.#velocity);
        this.#value = blend(this.#value, value, cutoff, seconds);
        this.#rawValue = value;
        this.#timestamp = timestampMs;
        return true;
    }

    get value() {
        return this.#value;
    }

    velocityAt(timestampMs) {
        if (!Number.isFinite(timestampMs) || timestampMs < this.#timestamp)
            throw new RangeError('Release timestamp must be finite and at least the last sample timestamp');
        if (this.#timestamp === undefined)
            return 0;
        const seconds = (timestampMs - this.#timestamp) / 1000;
        return this.#velocity * Math.exp(-TAU * this.#derivativeCutoff * seconds);
    }
}
