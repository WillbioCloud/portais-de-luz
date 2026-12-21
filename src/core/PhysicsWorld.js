import * as THREE from 'three';

/**
 * Sistema de colisões 3D leves e estáveis + consultas de terreno escalável e água com física.
 * Suporta:
 * - Colisores laterais (cilindros, esferas, OBBs) com topo respeitado para permitir pular e subir em pedras!
 * - Superfícies escaláveis (pedras costeiras, degraus e píer) integradas diretamente em getGroundHeight(x, z, refY)
 * - Altura de ondas da água em tempo real para arrasto, empuxo e nado.
 */
export class PhysicsWorld {
  constructor() {
    this.colliders = [];
    this.walkableSurfaces = []; // pedras escaláveis, píer, plataformas orgânicas
    this.groundHeightFn = () => 0;
    this.waterHeightFn = null;
    this.boundaryConstraintFn = null;
    this.ceilingHeightFn = null;
    this.worldRadiusLimit = 85;
  }

  clear() {
    this.colliders.length = 0;
    this.walkableSurfaces.length = 0;
    this.groundHeightFn = () => 0;
    this.waterHeightFn = null;
    this.boundaryConstraintFn = null;
    this.ceilingHeightFn = null;
    this.worldRadiusLimit = 85;
  }

  /**
   * Registra restrição contínua de fronteira/SDF (ex.: paredes orgânicas de caverna).
   * fn(x, z) deve retornar { sdf, nx, nz }, onde sdf < 0 é área interna caminhável,
   * sdf >= 0 é rocha sólida e (nx, nz) é a normal unitária apontando para DENTRO da área caminhável.
   */
  setCaveBoundsFn(fn) {
    this.boundaryConstraintFn = fn || null;
  }

  addBoundaryConstraint(fn) {
    this.boundaryConstraintFn = fn || null;
  }

  /**
   * Registra função opcional de altura do teto (ex.: túneis e salão abobadado da caverna).
   */
  setCeilingHeightFn(fn) {
    this.ceilingHeightFn = fn || null;
  }

  getCeilingHeight(x, z) {
    return this.ceilingHeightFn ? this.ceilingHeightFn(x, z) : Infinity;
  }

  evaluateBoundary(x, z) {
    return this.boundaryConstraintFn ? this.boundaryConstraintFn(x, z) : null;
  }

  /**
   * Garante que um ponto 3D da câmera permaneça dentro da caverna (longe das paredes, chão e teto).
   */
  clampCameraPoint(lookAt, point, wallClearance = 0.42, ceilingClearance = 0.38) {
    if (this.boundaryConstraintFn) {
      for (let k = 0; k < 3; k++) {
        const b = this.boundaryConstraintFn(point.x, point.z);
        if (!b || b.sdf <= -wallClearance) break;
        const push = b.sdf + wallClearance;
        point.x += b.nx * push;
        point.z += b.nz * push;
      }
    }
    const groundY = this.getGroundHeight(point.x, point.z, lookAt ? lookAt.y : Infinity);
    if (point.y < groundY + 0.28) {
      point.y = groundY + 0.28;
    }
    if (this.ceilingHeightFn) {
      const ceilY = this.ceilingHeightFn(point.x, point.z);
      const maxY = Math.max(groundY + 0.45, ceilY - ceilingClearance);
      if (point.y > maxY) {
        point.y = maxY;
      }
    }
    return point;
  }

  setGroundHeightFn(fn) {
    this.groundHeightFn = fn || (() => 0);
  }

  setWaterHeightFn(fn) {
    this.waterHeightFn = fn || null;
  }

  setWorldRadiusLimit(radius) {
    this.worldRadiusLimit = radius;
  }

  /**
   * Registra uma superfície escalável (ex: pedra costeira em domo/platô ou deck de píer).
   * fn(x, z) deve retornar a altura Y do topo na posição (x, z) ou -Infinity se fora da área.
   */
  addWalkableSurface(fn, tag = 'rock_top') {
    this.walkableSurfaces.push({ fn, tag });
  }

  /**
   * Atalho elegante para registrar uma pedra costeira ESCALÁVEL:
   * - Se o jogador caminha contra o lado de uma pedra alta, desliza suavemente
   * - Se o jogador pula ou sobe por uma pedra baixa/degrau, caminha naturalmente sobre o topo arredondado!
   */
  addClimbableRock(x, z, baseY, radiusX, radiusZ, height, rotY = 0, tag = 'climb_rock') {
    const cos = Math.cos(-rotY);
    const sin = Math.sin(-rotY);

    // Superfície caminhável em domo achatado suave (muito gostosa de subir e ficar em cima!)
    this.addWalkableSurface((wx, wz) => {
      const dx = wx - x;
      const dz = wz - z;
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      const normSq = (lx * lx) / (radiusX * radiusX) + (lz * lz) / (radiusZ * radiusZ);
      if (normSq >= 1.0) return -Infinity;
      // Platô orgânico suave (curva de domo suavizado no topo)
      const profile = Math.pow(1 - normSq, 0.42);
      return baseY + height * profile;
    }, tag);

    // Colisor lateral menor que o topo (só bloqueia o núcleo inferior quando o jogador está abaixo do topo!)
    if (height > 0.58) {
      const coreR = Math.min(radiusX, radiusZ) * 0.72;
      this.addCylinder(x, z, coreR, baseY - 0.5, baseY + height * 0.68, `${tag}_side`);
    }
  }

  addCylinder(x, z, radius, minY, maxY, tag = 'pillar') {
    const collider = { type: 'cylinder', x, z, radius, minY, maxY, tag, enabled: true };
    this.colliders.push(collider);
    return collider;
  }

  addSphere(x, y, z, radius, tag = 'rock') {
    const collider = { type: 'sphere', x, y, z, radius, tag, enabled: true };
    this.colliders.push(collider);
    return collider;
  }

  addBox(centerX, centerY, centerZ, halfX, halfY, halfZ, rotationY = 0, tag = 'wall') {
    const collider = {
      type: 'obb',
      cx: centerX,
      cy: centerY,
      cz: centerZ,
      hx: halfX,
      hy: halfY,
      hz: halfZ,
      cos: Math.cos(-rotationY),
      sin: Math.sin(-rotationY),
      cosInv: Math.cos(rotationY),
      sinInv: Math.sin(rotationY),
      tag,
      enabled: true,
    };
    this.colliders.push(collider);
    return collider;
  }

  /**
   * Retorna altura do chão incluindo pedras escaláveis e píer.
   * Se refY for informado (altura atual dos pés do personagem), ignora superfícies altas demais
   * acima da cabeça/degrau (evitando teleporte para cima de paredões — exige pular para subir!).
   */
  getGroundHeight(x, z, refY = Infinity) {
    let h = this.groundHeightFn(x, z);
    const maxReachable = refY + 0.58;

    for (let i = 0; i < this.walkableSurfaces.length; i++) {
      const surfY = this.walkableSurfaces[i].fn(x, z);
      if (surfY > h && surfY <= maxReachable) {
        h = surfY;
      }
    }
    return h;
  }

  getWaterHeight(x, z, elapsedTime = 0) {
    return this.waterHeightFn ? this.waterHeightFn(x, z, elapsedTime) : null;
  }

  getGroundNormal(x, z, out = new THREE.Vector3(), refY = Infinity) {
    const eps = 0.22;
    const hL = this.getGroundHeight(x - eps, z, refY);
    const hR = this.getGroundHeight(x + eps, z, refY);
    const hD = this.getGroundHeight(x, z - eps, refY);
    const hU = this.getGroundHeight(x, z + eps, refY);
    out.set(hL - hR, 2 * eps, hD - hU).normalize();
    return out;
  }

  resolveCapsuleCollisions(position, velocity, capsuleRadius, capsuleHeight, iterations = 3) {
    const feetY = position.y;
    const headY = position.y + capsuleHeight;
    let collided = false;

    for (let iter = 0; iter < iterations; iter++) {
      let pushedThisIter = false;

      for (let i = 0; i < this.colliders.length; i++) {
        const c = this.colliders[i];
        if (c.enabled === false) continue;

        if (c.type === 'cylinder') {
          if (headY <= c.minY + 0.05 || feetY >= c.maxY - 0.08) continue;

          const dx = position.x - c.x;
          const dz = position.z - c.z;
          const distSq = dx * dx + dz * dz;
          const minDist = capsuleRadius + c.radius;

          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            let nx, nz;
            if (dist > 1e-5) {
              nx = dx / dist;
              nz = dz / dist;
            } else {
              nx = 1;
              nz = 0;
            }
            const penetration = minDist - dist;
            position.x += nx * penetration;
            position.z += nz * penetration;

            const vn = velocity.x * nx + velocity.z * nz;
            if (vn < 0) {
              velocity.x -= vn * nx;
              velocity.z -= vn * nz;
            }
            collided = true;
            pushedThisIter = true;
          }
        } else if (c.type === 'sphere') {
          const segMinY = feetY + capsuleRadius;
          const segMaxY = Math.max(segMinY, headY - capsuleRadius);
          const closestY = Math.max(segMinY, Math.min(segMaxY, c.y));

          const dx = position.x - c.x;
          const dy = closestY - c.y;
          const dz = position.z - c.z;
          const distSq = dx * dx + dy * dy + dz * dz;
          const minDist = capsuleRadius + c.radius;

          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            const nx = dist > 1e-5 ? dx / dist : 1;
            const nz = dist > 1e-5 ? dz / dist : 0;
            const horizLen = Math.hypot(nx, nz) || 1;
            const hnx = nx / horizLen;
            const hnz = nz / horizLen;
            const penetration = minDist - dist;
            position.x += hnx * penetration;
            position.z += hnz * penetration;

            const vn = velocity.x * hnx + velocity.z * hnz;
            if (vn < 0) {
              velocity.x -= vn * hnx;
              velocity.z -= vn * hnz;
            }
            collided = true;
            pushedThisIter = true;
          }
        } else if (c.type === 'obb') {
          if (headY <= c.cy - c.hy + 0.05 || feetY >= c.cy + c.hy - 0.08) continue;

          const rx = position.x - c.cx;
          const rz = position.z - c.cz;
          const lx = rx * c.cos - rz * c.sin;
          const lz = rx * c.sin + rz * c.cos;

          const clampedX = Math.max(-c.hx, Math.min(c.hx, lx));
          const clampedZ = Math.max(-c.hz, Math.min(c.hz, lz));

          const dx = lx - clampedX;
          const dz = lz - clampedZ;
          const distSq = dx * dx + dz * dz;

          if (distSq < capsuleRadius * capsuleRadius) {
            let lnx = 0;
            let lnz = 0;
            let pen = 0;

            if (distSq > 1e-6) {
              const dist = Math.sqrt(distSq);
              lnx = dx / dist;
              lnz = dz / dist;
              pen = capsuleRadius - dist;
            } else {
              const ox = c.hx - Math.abs(lx);
              const oz = c.hz - Math.abs(lz);
              if (ox < oz) {
                lnx = lx >= 0 ? 1 : -1;
                pen = ox + capsuleRadius;
              } else {
                lnz = lz >= 0 ? 1 : -1;
                pen = oz + capsuleRadius;
              }
            }

            const wnx = lnx * c.cosInv - lnz * c.sinInv;
            const wnz = lnx * c.sinInv + lnz * c.cosInv;

            position.x += wnx * pen;
            position.z += wnz * pen;

            const vn = velocity.x * wnx + velocity.z * wnz;
            if (vn < 0) {
              velocity.x -= vn * wnx;
              velocity.z -= vn * wnz;
            }
            collided = true;
            pushedThisIter = true;
          }
        }
      }

      // Restrição contínua de paredes orgânicas por SDF (ex.: Caverna Escura)
      if (this.boundaryConstraintFn) {
        const wallMargin = capsuleRadius + 0.16;
        const b = this.boundaryConstraintFn(position.x, position.z);
        if (b && b.sdf > -wallMargin) {
          const pen = b.sdf + wallMargin;
          position.x += b.nx * pen;
          position.z += b.nz * pen;

          const vn = velocity.x * b.nx + velocity.z * b.nz;
          if (vn < 0) {
            velocity.x -= vn * b.nx;
            velocity.z -= vn * b.nz;
          }
          collided = true;
          pushedThisIter = true;
        }
      }

      // Limite superior de teto rochoso (quando em túneis/cavernas)
      if (this.ceilingHeightFn) {
        const ceilY = this.ceilingHeightFn(position.x, position.z);
        if (position.y + capsuleHeight > ceilY - 0.12) {
          position.y = Math.min(position.y, ceilY - 0.12 - capsuleHeight);
          if (velocity.y > 0) velocity.y = 0;
          collided = true;
        }
      }

      const rSq = position.x * position.x + position.z * position.z;
      if (rSq > this.worldRadiusLimit * this.worldRadiusLimit) {
        const r = Math.sqrt(rSq);
        const nx = position.x / r;
        const nz = position.z / r;
        position.x = nx * this.worldRadiusLimit;
        position.z = nz * this.worldRadiusLimit;
        const vn = velocity.x * nx + velocity.z * nz;
        if (vn > 0) {
          velocity.x -= vn * nx;
          velocity.z -= vn * nz;
        }
        collided = true;
      }

      if (!pushedThisIter) break;
    }

    return collided;
  }
}
