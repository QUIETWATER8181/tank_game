// @generated tools/native25d/make-runtime-manifest.js（路线A P2 主游戏试点只带 e50 一套；不要手改）
(function () {
  "use strict";
  window.TankGame = window.TankGame || {};
  window.TankGame.Native25DAtlas = {
    "version": 1,
    "style": "A-native25d",
    "sets": {
      "e50": {
        "camera": {
          "elevationDeg": 50,
          "pitchDeg": 40,
          "k": 0.766
        },
        "options": {
          "elevationDeg": 50,
          "ppm": 22,
          "frameW": 224,
          "frameH": 256,
          "anchorX": 112,
          "anchorY": 150,
          "directions": 32,
          "weaponZScale": 0.6,
          "weaponZShift": -1.15,
          "outline": 1.6,
          "grain": 3,
          "levels": 26,
          "style": "texture"
        },
        "meta": {
          "player": {
            "muzzleDistance": 44,
            "halfLength": 31.46,
            "halfWidth": 15.73,
            "height": 13.13
          },
          "enemy": {
            "muzzleDistance": 46,
            "halfLength": 33.15,
            "halfWidth": 21.76,
            "height": 13.14
          },
          "turret": {
            "muzzleDistance": 63.86,
            "halfLength": 39.29,
            "halfWidth": 39.29,
            "height": 47.31
          }
        },
        "atlases": {
          "player-hull": {
            "file": "assets/images/native25d/futureTech-e50/player-hull.png",
            "cols": 8,
            "rows": 4,
            "frames": 32,
            "frameW": 224,
            "frameH": 256,
            "anchorX": 112,
            "anchorY": 150
          },
          "player-turret": {
            "file": "assets/images/native25d/futureTech-e50/player-turret.png",
            "cols": 8,
            "rows": 4,
            "frames": 32,
            "frameW": 224,
            "frameH": 256,
            "anchorX": 112,
            "anchorY": 150
          },
          "enemy-hull": {
            "file": "assets/images/native25d/futureTech-e50/enemy-hull.png",
            "cols": 8,
            "rows": 4,
            "frames": 32,
            "frameW": 224,
            "frameH": 256,
            "anchorX": 112,
            "anchorY": 150
          },
          "enemy-turret": {
            "file": "assets/images/native25d/futureTech-e50/enemy-turret.png",
            "cols": 8,
            "rows": 4,
            "frames": 32,
            "frameW": 224,
            "frameH": 256,
            "anchorX": 112,
            "anchorY": 150
          },
          "turret-base": {
            "file": "assets/images/native25d/futureTech-e50/turret-base.png",
            "cols": 1,
            "rows": 1,
            "frames": 1,
            "frameW": 224,
            "frameH": 256,
            "anchorX": 112,
            "anchorY": 150
          },
          "turret-gun": {
            "file": "assets/images/native25d/futureTech-e50/turret-gun.png",
            "cols": 8,
            "rows": 4,
            "frames": 32,
            "frameW": 224,
            "frameH": 256,
            "anchorX": 112,
            "anchorY": 150
          }
        }
      }
    }
  };
}());
