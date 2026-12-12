import {MotionValue} from '../motion/motion-value.js';

// Two low-pass filters split mono 16 kHz audio into three broad bands.
export class Levels {
    #bass = 0;
    #mid = 0;
    #values = [0, 0, 0];

    sample(samples) {
        const energy = [0, 0, 0];
        for (const sample of samples) {
            const x = sample / 32768;
            this.#bass += 0.075 * (x - this.#bass);
            this.#mid += 0.55 * (x - this.#mid);
            energy[0] += this.#bass ** 2;
            energy[1] += (this.#mid - this.#bass) ** 2;
            energy[2] += (x - this.#mid) ** 2;
        }
        const decay = Math.exp(-samples.length / 2200);
        this.#values = energy.map((sum, i) => {
            const rms = Math.sqrt(sum / Math.max(1, samples.length));
            const level = Math.min(1, Math.log1p(rms * [90, 130, 300][i]) / 3.3);
            return Math.max(level, this.#values[i] * decay);
        });
        return this.#values;
    }
}

// Keep velocity when a new sample or a play/pause event interrupts the glide.
export class MeterMotion {
    #bars = Array.from({length: 3}, () => new MotionValue(0, {
        angularFrequency: 25,
        dampingRatio: 1,
        positionTolerance: 0.002,
        velocityTolerance: 0.05,
    }));

    target(values, immediate = false) {
        this.#bars.forEach((bar, i) => {
            if (immediate)
                bar.jumpTo(values[i]);
            else
                bar.animateTo(values[i]);
        });
    }

    advance(ms) {
        return this.#bars.map(bar => bar.advance(ms));
    }

    get idle() {
        return this.#bars.every(bar => bar.state === 'idle');
    }
}
