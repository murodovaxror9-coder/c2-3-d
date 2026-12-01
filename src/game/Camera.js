import * as THREE from 'three';
import { clamp, damp, DEG } from '../utils/helpers.js';

/**
 * First-person camera: yaw/pitch look, visual recoil punch, zoom (FOV) and landing dip.
 * Field of view is configured as a horizontal FOV and converted for the current aspect ratio.
 */
export class FPSCamera {
  constructor(aspect) {
    this.camera = new THREE.PerspectiveCamera(70, aspect, 0.05, 600);
    this.camera.rotation.order = 'YXZ';
    this.yaw = 0;
    this.pitch = 0;
    this.punchPitch = 0;
    this.punchYaw = 0;
    this.horizontalFov = 100;
    this.zoomFov = null; // vertical fov override while aiming/scoped
    this.currentFov = 70;
    this.landOffset = 0;
    this.shake = 0;
    this.deathTilt = 0;
    this.recoilPitch = 0; // persistent spray recoil set by the weapon system
    this.recoilYaw = 0;
  }

  baseVerticalFov() {
    const h = this.horizontalFov * DEG;
    return (2 * Math.atan(Math.tan(h / 2) / this.camera.aspect)) / DEG;
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Apply mouse movement. sensitivity follows the familiar 0.022 deg/count convention. */
  look(dx, dy, sensitivity, invertY = false) {
    const zoomMul = this.zoomFov ? this.zoomFov / this.baseVerticalFov() : 1;
    const k = sensitivity * 0.022 * DEG * zoomMul;
    this.yaw -= dx * k;
    this.pitch -= dy * k * (invertY ? -1 : 1);
    this.pitch = clamp(this.pitch, -89 * DEG, 89 * DEG);
  }

  addPunch(pitchRad, yawRad) {
    this.punchPitch += pitchRad;
    this.punchYaw += yawRad;
  }

  update(dt, eye, recoverRate = 9) {
    this.punchPitch = damp(this.punchPitch, 0, recoverRate, dt);
    this.punchYaw = damp(this.punchYaw, 0, recoverRate, dt);
    this.landOffset = damp(this.landOffset, 0, 10, dt);
    this.shake = damp(this.shake, 0, 6, dt);

    const target = this.zoomFov || this.baseVerticalFov();
    this.currentFov = damp(this.currentFov, target, this.zoomFov && this.zoomFov < 30 ? 40 : 14, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.01) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.set(eye.x, eye.y - this.landOffset, eye.z);
    const sx = (Math.random() - 0.5) * this.shake;
    const sy = (Math.random() - 0.5) * this.shake;
    this.camera.rotation.set(
      clamp(this.pitch + this.punchPitch + this.recoilPitch + sy, -89.9 * DEG, 89.9 * DEG),
      this.yaw + this.punchYaw + this.recoilYaw + sx,
      this.deathTilt,
    );
  }

  /** Direction the player is aiming (ignores visual punch – recoil is added by the weapon). */
  aimDirection(out = new THREE.Vector3()) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }
}
