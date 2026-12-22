import {TouchpadEdges} from './motion/touchpad-edges.js';
import {PanelEdges} from './capsule/panel-edges.js';
import * as ShellMain from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {MediaCapsule} from './capsule/media-capsule.js';
import {ShellMotion} from './motion/shell-motion.js';
import {TouchpadSwitch} from './touchpad-switch.js';

export default class MaterialGnome extends Extension {
    enable() {
        this._capsule = new MediaCapsule();
        this._gestures = new TouchpadSwitch();
        this._touchpadEdges = new TouchpadEdges(this.path);
        this._motion = new ShellMotion();
        this._edges = new PanelEdges(this._capsule.panelActor);
        ShellMain.panel.add_style_class_name('material-gnome-panel');
    }

    disable() {
        ShellMain.panel.remove_style_class_name('material-gnome-panel');
        this._edges?.destroy();
        this._edges = null;
        this._motion?.destroy();
        this._touchpadEdges?.destroy();
        this._touchpadEdges = null;
        this._gestures?.destroy();
        this._capsule?.destroy();
        this._motion = this._gestures = this._capsule = null;
    }
}
