import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {coverBox} from './capsule-layout.js';

// A CSS radius only rounds the widget background, not its image child.
function roundedMask() {
    const snippet = Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT,
        'uniform vec3 frame;', `
        vec2 halfSize = frame.xy * 0.5;
        vec2 uv = cogl_tex_coord_in[0].xy;
        vec2 pixels = vec2(1.0 / length(dFdx(uv)), 1.0 / length(dFdy(uv)));
        vec2 delta = abs(uv - 0.5) * pixels - halfSize + frame.z;
        // The allocation already clips straight edges. Only mask the corners.
        float distanceToEdge = length(max(delta, 0.0)) - frame.z;
        cogl_color_out *= 1.0 - smoothstep(-0.5, 0.5, distanceToEdge);
    `);
    return Clutter.ShaderEffect.new_with_snippet(snippet);
}

export class ArtworkLayer {
    #mask = roundedMask();
    #blur;
    #image = new Clutter.Actor({content_gravity: Clutter.ContentGravity.RESIZE_FILL});
    #aspect = 1;

    constructor(blurred = false) {
        this.actor = new St.Widget({
            layout_manager: new Clutter.FixedLayout(),
            clip_to_allocation: true,
            visible: false,
        });
        if (blurred) {
            this.#blur = new Shell.BlurEffect({mode: Shell.BlurMode.ACTOR, brightness: 1});
            this.#image.add_effect(this.#blur);
        }
        this.actor.add_child(this.#image);
        if (!blurred)
            this.actor.add_effect(this.#mask);
    }

    setImage(content, aspect) {
        this.#aspect = aspect;
        this.#image.content = content;
        this.actor.visible = false;
    }

    place(width, height, scale, opacity = 255) {
        this.actor.visible = !!this.#image.content && opacity > 0;
        if (!this.actor.visible)
            return;
        this.actor.opacity = opacity;
        this.actor.set_size(width, height);
        const radius = Math.min((this.#blur ? 20 : 12) * scale, width / 2, height / 2);
        const density = this.actor.get_resource_scale();
        if (!this.#blur)
            this.#mask.set_uniform_float('frame', 3, [width * density, height * density, radius * density]);
        const pad = this.#blur ? scale * 36 : 0;
        const [x, y, w, h] = coverBox(width + 2 * pad, height + 2 * pad, this.#aspect);
        this.#image.set_position(x - pad, y - pad);
        this.#image.set_size(w, h);
        if (this.#blur)
            this.#blur.radius = Math.round(Math.min(64 * scale, height * 0.95));
    }

    drift(phase, scale) {
        this.#image.translation_x = Math.sin(phase) * 32 * scale;
        this.#image.translation_y = Math.sin(phase * 2) * 28 * scale;
    }
}

// Concave shoulders join the top edge. The lower corners curve inward.
export function notchMask(side = 'center') {
    const coordinate = side === 'left' ? 'pixel.x' : side === 'right' ? '-pixel.x' : 'abs(pixel.x)';
    const snippet = Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, 'uniform vec4 shape;', `
        vec2 uv = cogl_tex_coord_in[0].xy;
        vec2 pixel = (uv - 0.5) / vec2(length(dFdx(uv)), length(dFdy(uv)));
        float edge = shape.x * 0.5 - ${coordinate};
        float y = pixel.y + shape.y * 0.5;
        float shoulder = shape.z;
        float r = shape.w;
        // Measure perpendicular to the curve, including where it is horizontal.
        float inside = edge - shoulder;
        if (y < shoulder)
            inside = length(vec2(edge, y - shoulder)) - shoulder;
        else if (y > shape.y - r && inside < r)
            inside = r - length(vec2(inside - r, y - shape.y + r));
        cogl_color_out *= smoothstep(-0.5, 0.5, inside);
    `);
    return Clutter.ShaderEffect.new_with_snippet(snippet);
}
