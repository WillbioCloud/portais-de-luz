import * as THREE from 'three';

/**
 * Simulação física real de tecido (Verlet) para a capa estilo Sky: Children of the Light.
 * - Reage à velocidade do personagem, gravidade, vento etéreo, curvas e planagem
 * - Colisão suave contra o corpo para nunca atravessar as costas
 * - Restrições limitadas (clamped) garantindo 0 explosões ou distorções estranhas
 */
export class CapePhysics {
  constructor(cols = 7, rows = 8) {
    this.cols = cols;
    this.rows = rows;
    this.count = cols * rows;

    this.positions = [];
    this.prevPositions = [];
    this.pinned = new Uint8Array(this.count);
    this.constraints = [];

    // Dimensões orgânicas da capa (trapezoidal fluida que alarga em direção à barra)
    this.topWidth = 0.42;
    this.bottomWidth = 0.92;
    this.capeLength = 0.98;

    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1);
      const rowWidth = THREE.MathUtils.lerp(this.topWidth, this.bottomWidth, Math.pow(v, 0.85));
      for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1) - 0.5;
        const x = u * rowWidth;
        const y = -v * this.capeLength;
        const z = -0.14 - v * 0.14 - Math.cos(u * Math.PI) * 0.05;
        this.positions.push(new THREE.Vector3(x, y, z));
        this.prevPositions.push(new THREE.Vector3(x, y, z));
        if (r === 0) {
          this.pinned[r * cols + c] = 1;
        }
      }
    }

    const addConstraint = (a, b, stiffness = 1.0) => {
      const rest = this.positions[a].distanceTo(this.positions[b]);
      this.constraints.push({ a, b, rest, stiffness });
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        if (c < cols - 1) addConstraint(idx, idx + 1, 0.95); // horizontal
        if (r < rows - 1) addConstraint(idx, idx + cols, 1.0); // vertical
        if (r < rows - 1 && c < cols - 1) {
          addConstraint(idx, idx + cols + 1, 0.55); // cisalhamento
          addConstraint(idx + 1, idx + cols, 0.55);
        }
        if (r < rows - 2) addConstraint(idx, idx + cols * 2, 0.25); // resistência a dobra
      }
    }

    // Geometria suave de malha dupla face com gradiente de vértices
    this.geometry = new THREE.BufferGeometry();
    const posArray = new Float32Array(this.count * 3);
    const uvArray = new Float32Array(this.count * 2);
    const colorArray = new Float32Array(this.count * 3);
    const indices = [];

    const topCol = new THREE.Color('#2d3e5f'); // azul-ardósia profundo elegante (contrasta lindo na Sala Branca!)
    const midCol = new THREE.Color('#3f5884');
    const hemCol = new THREE.Color('#e8c888'); // barra dourada luminosa estilo Sky

    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1);
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const u = c / (cols - 1);
        uvArray[idx * 2] = u;
        uvArray[idx * 2 + 1] = 1 - v;

        const col = new THREE.Color();
        if (v < 0.78) {
          col.copy(topCol).lerp(midCol, v / 0.78);
        } else {
          col.copy(midCol).lerp(hemCol, (v - 0.78) / 0.22);
        }
        colorArray[idx * 3] = col.r;
        colorArray[idx * 3 + 1] = col.g;
        colorArray[idx * 3 + 2] = col.b;
      }
    }

    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = a + cols;
        const e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }

    this.geometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvArray, 2));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colorArray, 3));
    this.geometry.setIndex(indices);

    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.08,
      side: THREE.DoubleSide,
      emissive: new THREE.Color('#1d2c48'),
      emissiveIntensity: 0.25,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;

    this._anchorPoints = [];
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1) - 0.5;
      // Curva suave acompanhando o colarinho/ombros
      const archZ = -0.11 - Math.cos(u * Math.PI) * 0.065;
      const archY = -Math.abs(u) * 0.05;
      this._anchorPoints.push(new THREE.Vector3(u * this.topWidth, archY, archZ));
    }

    this._tmpVec = new THREE.Vector3();
    this._tmpBack = new THREE.Vector3();
    this._bodyCenter = new THREE.Vector3();
    this._initializedWorld = false;
  }

  /**
   * Reposiciona imediatamente a capa nos ombros (usado no spawn e ao atravessar portais)
   */
  resetAtShoulder(shoulderWorldMatrix) {
    const backDir = new THREE.Vector3(0, 0, -1)
      .applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(shoulderWorldMatrix))
      .normalize();

    for (let r = 0; r < this.rows; r++) {
      const v = r / (this.rows - 1);
      for (let c = 0; c < this.cols; c++) {
        const idx = r * this.cols + c;
        const anchor = this._anchorPoints[c].clone().applyMatrix4(shoulderWorldMatrix);
        anchor.y -= v * this.capeLength;
        anchor.addScaledVector(backDir, v * 0.22);
        this.positions[idx].copy(anchor);
        this.prevPositions[idx].copy(anchor);
      }
    }
    this._initializedWorld = true;
    this._syncGeometry();
  }

  update(dt, time, shoulderWorldMatrix, bodyWorldPos, characterVelocity, isGliding) {
    if (!this._initializedWorld) {
      this.resetAtShoulder(shoulderWorldMatrix);
      return;
    }

    const safeDt = Math.min(dt, 0.033);
    const dtSq = safeDt * safeDt;
    const damping = isGliding ? 0.96 : 0.935;

    // 1. Atualiza pontos fixos do colarinho
    for (let c = 0; c < this.cols; c++) {
      this._tmpVec.copy(this._anchorPoints[c]).applyMatrix4(shoulderWorldMatrix);
      this.positions[c].copy(this._tmpVec);
      this.prevPositions[c].copy(this._tmpVec);
    }

    // Direção traseira da capa para empuxo suave ao planar
    const rotQuat = new THREE.Quaternion().setFromRotationMatrix(shoulderWorldMatrix);
    this._tmpBack.set(0, 0, -1).applyQuaternion(rotQuat).normalize();

    // 2. Integração Verlet com vento suave + arrasto de movimento + planagem
    const gravityY = isGliding ? -3.4 : -13.5;

    for (let r = 1; r < this.rows; r++) {
      const v = r / (this.rows - 1);
      for (let c = 0; c < this.cols; c++) {
        const idx = r * this.cols + c;
        const p = this.positions[idx];
        const prev = this.prevPositions[idx];

        let vx = (p.x - prev.x) * damping;
        let vy = (p.y - prev.y) * damping;
        let vz = (p.z - prev.z) * damping;

        // Limite de deslocamento por frame para evitar esticamentos em lag spikes
        const stepSpeed = Math.hypot(vx, vy, vz);
        if (stepSpeed > 0.35) {
          const s = 0.35 / stepSpeed;
          vx *= s;
          vy *= s;
          vz *= s;
        }

        prev.copy(p);

        // Brisa orgânica estilo Sky (ondulação fluida na barra da capa)
        const wave = Math.sin(time * 3.1 + c * 0.75 + r * 0.55) * 0.85 * v;
        const flutter = Math.cos(time * 4.7 + c * 1.1) * 0.45 * v;

        const glideLift = isGliding ? 4.8 * v : 0;
        const speedDrag = Math.min(1, Math.hypot(characterVelocity.x, characterVelocity.z) / 7);

        const ax =
          -characterVelocity.x * (0.45 + 0.35 * v) +
          this._tmpBack.x * (1.8 + speedDrag * 3.6 + glideLift) +
          wave * 0.65;
        const ay = gravityY + glideLift * 1.1 + flutter * 0.35;
        const az =
          -characterVelocity.z * (0.45 + 0.35 * v) +
          this._tmpBack.z * (1.8 + speedDrag * 3.6 + glideLift) +
          wave * 0.45;

        p.x += vx + ax * dtSq;
        p.y += vy + ay * dtSq;
        p.z += vz + az * dtSq;
      }
    }

    // 3. Relaxamento de restrições + colisão contra o tronco do personagem
    this._bodyCenter.set(bodyWorldPos.x, bodyWorldPos.y + 0.72, bodyWorldPos.z);
    const bodyRadius = 0.31;
    const minGroundY = bodyWorldPos.y + 0.08;

    for (let iter = 0; iter < 5; iter++) {
      for (let i = 0; i < this.constraints.length; i++) {
        const con = this.constraints[i];
        const pA = this.positions[con.a];
        const pB = this.positions[con.b];
        const dx = pB.x - pA.x;
        const dy = pB.y - pA.y;
        const dz = pB.z - pA.z;
        const dist = Math.hypot(dx, dy, dz) || 0.0001;
        const diff = ((dist - con.rest) / dist) * con.stiffness;

        const pinA = this.pinned[con.a];
        const pinB = this.pinned[con.b];

        if (pinA && !pinB) {
          pB.x -= dx * diff;
          pB.y -= dy * diff;
          pB.z -= dz * diff;
        } else if (!pinA && pinB) {
          pA.x += dx * diff;
          pA.y += dy * diff;
          pA.z += dz * diff;
        } else if (!pinA && !pinB) {
          const half = diff * 0.5;
          pA.x += dx * half;
          pA.y += dy * half;
          pA.z += dz * half;
          pB.x -= dx * half;
          pB.y -= dy * half;
          pB.z -= dz * half;
        }
      }

      // Colisão suave com o cilindro do corpo e chão
      for (let i = this.cols; i < this.count; i++) {
        const p = this.positions[i];
        if (p.y < minGroundY) p.y = minGroundY;

        const dx = p.x - this._bodyCenter.x;
        const dz = p.z - this._bodyCenter.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bodyRadius * bodyRadius && p.y < bodyWorldPos.y + 1.25) {
          const d = Math.sqrt(dSq) || 0.001;
          const push = bodyRadius - d;
          p.x += (dx / d) * push;
          p.z += (dz / d) * push;
        }
      }
    }

    this._syncGeometry();
  }

  _syncGeometry() {
    const posAttr = this.geometry.attributes.position;
    for (let i = 0; i < this.count; i++) {
      const p = this.positions[i];
      posAttr.setXYZ(i, p.x, p.y, p.z);
    }
    posAttr.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}
