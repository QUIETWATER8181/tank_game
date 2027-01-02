(function () {
  "use strict";

  var TankGame = window.TankGame = window.TankGame || {};
  var Config = TankGame.Config;

  function createRng(seed) {
    var value = seed >>> 0;
    return function () {
      value += 0x6D2B79F5;
      var result = value;
      result = Math.imul(result ^ result >>> 15, result | 1);
      result ^= result + Math.imul(result ^ result >>> 7, result | 61);
      return ((result ^ result >>> 14) >>> 0) / 4294967296;
    };
  }

  function hash2(x, y, salt) {
    var value = Math.imul((x | 0) ^ 0x45D9F3B, 0x27D4EB2D);
    value = Math.imul(value ^ (y | 0), 0x165667B1);
    value = Math.imul(value ^ (salt | 0), 0x9E3779B1);
    value ^= value >>> 15;
    return (value >>> 0) / 4294967296;
  }

  // 装饰物局部坐标里的“脚底”位置，用来把立牌底部锚在地面上。
  var DECOR_BASE = {
    rock: 17,
    bush: 16,
    deadGrass: 16,
    scorchedRoot: 18,
    crate: 16,
    barrel: 12,
    sandbag: 10,
    ammoBox: 12,
    drum: 10,
    tire: 7,
    barbedWire: 6,
    rubble: 6
  };

  function rect(context, x, y, width, height, color) {
    context.fillStyle = color;
    context.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  }

  function makeGrid(rows, columns, initialValue) {
    return Array.from({ length: rows }, function () {
      return Array.from({ length: columns }, function () { return initialValue; });
    });
  }

  function reserveArea(reserved, left, top, right, bottom) {
    for (var row = Math.max(1, top); row <= Math.min(reserved.length - 2, bottom); row += 1) {
      for (var column = Math.max(1, left); column <= Math.min(reserved[0].length - 2, right); column += 1) {
        reserved[row][column] = true;
      }
    }
  }

  function reserveCorridor(reserved, from, to, width) {
    var half = Math.max(0, Math.floor((width - 1) / 2));
    reserveArea(reserved, Math.min(from.column, to.column), from.row - half, Math.max(from.column, to.column), from.row + width - half - 1);
    reserveArea(reserved, to.column - half, Math.min(from.row, to.row), to.column + width - half - 1, Math.max(from.row, to.row));
  }

  // ---------------------------------------------------------------- 无尽专用 2.5D 布局（2026-12-25）
  // 一张固定骨架 × 六套环境皮。布局种子固定，不随关卡 / 环境变化；仅装饰与配色换主题。
  var ENDLESS_LAYOUT_VERSION = "endless-fortress-v1";
  var ENDLESS_THEMES = {
    futureTech: {
      label: "未来科技", floor: "#16303a", floorAlt: "#224955", wall: "#2d697c", wallLight: "#70e5ff", accent: "#5cecff", hazard: "#ff6f91",
      decorations: ["techRelay", "holoTerminal", "ammoBox", "crate", "drum", "tire"]
    },
    ancientRuins: {
      label: "古老遗迹", floor: "#433b2d", floorAlt: "#5b4d36", wall: "#766348", wallLight: "#e2c282", accent: "#ffd166", hazard: "#e48b45",
      decorations: ["ruinColumn", "rubble", "rock", "deadGrass", "scorchedRoot", "sandbag"]
    },
    darkTunnel: {
      label: "阴暗地道", floor: "#20282b", floorAlt: "#303b3e", wall: "#435157", wallLight: "#92b7c0", accent: "#79d9d2", hazard: "#b6e36d",
      decorations: ["mineCart", "rock", "rubble", "drum", "crate", "barbedWire"]
    },
    forbiddenLab: {
      label: "禁区密所", floor: "#272b25", floorAlt: "#3b4432", wall: "#4e6249", wallLight: "#b4ef8a", accent: "#a7f26b", hazard: "#d382ff",
      decorations: ["specimenTank", "labConsole", "drum", "crate", "ammoBox", "rubble"]
    },
    cloudOcean: {
      label: "云端海洋", floor: "#294656", floorAlt: "#3c6477", wall: "#5b8ca1", wallLight: "#d5f5ff", accent: "#ffe28a", hazard: "#78dcff",
      decorations: ["skyBeacon", "crate", "rubble", "tire", "ammoBox", "bush"]
    },
    frostOutpost: {
      label: "寒霜前哨", floor: "#314650", floorAlt: "#48626d", wall: "#678592", wallLight: "#e4fbff", accent: "#9edcff", hazard: "#ff9d7d",
      decorations: ["iceSpire", "snowHeater", "rock", "deadGrass", "crate", "barbedWire"]
    }
  };
  var ENDLESS_ENEMY_CELLS = [
    [38, 20], [45, 26], [50, 30], [70, 23], [78, 30], [84, 18],
    [25, 15], [30, 30], [20, 36], [98, 14], [104, 26], [110, 34],
    [26, 46], [36, 52], [84, 46], [96, 52]
  ];
  var ENDLESS_KEY_ZONES = [
    { id: "southwest", label: "西南外环", left: 8, top: 42, right: 34, bottom: 66 },
    { id: "southeast", label: "东南外环", left: 86, top: 42, right: 112, bottom: 66 },
    { id: "northwest", label: "西北外环", left: 8, top: 12, right: 36, bottom: 36 },
    { id: "northeast", label: "东北外环", left: 86, top: 5, right: 112, bottom: 18 }
  ];
  var ENDLESS_ROUTE_POINTS = [
    { id: "west-outer", label: "西侧外环", cells: [[60, 72], [48, 72], [32, 72], [16, 72], [16, 58], [16, 42], [16, 26], [22, 16], [38, 12], [48, 14], [52, 20], [60, 22]] },
    { id: "east-outer", label: "东侧外环", cells: [[60, 72], [72, 72], [88, 72], [104, 72], [104, 58], [104, 42], [104, 26], [100, 16], [84, 12], [72, 14], [68, 20], [60, 22]] },
    { id: "west-inner", label: "西侧内环", cells: [[60, 72], [60, 62], [48, 62], [40, 54], [40, 42], [34, 32], [38, 24], [48, 22], [60, 22]] },
    { id: "east-inner", label: "东侧内环", cells: [[60, 72], [60, 64], [72, 64], [80, 56], [80, 44], [86, 34], [76, 28], [68, 24], [60, 22]] }
  ];

  function clearEndlessDisc(cells, center, radius) {
    var rows = cells.length;
    var columns = cells[0].length;
    var reach = Math.ceil(radius);
    for (var row = Math.max(1, center[1] - reach); row <= Math.min(rows - 2, center[1] + reach); row += 1) {
      for (var column = Math.max(1, center[0] - reach); column <= Math.min(columns - 2, center[0] + reach); column += 1) {
        if (Math.hypot(column - center[0], row - center[1]) <= radius + 0.001) { cells[row][column] = "."; }
      }
    }
  }

  function clearEndlessRectangle(cells, left, top, right, bottom) {
    for (var row = Math.max(1, top); row <= Math.min(cells.length - 2, bottom); row += 1) {
      for (var column = Math.max(1, left); column <= Math.min(cells[0].length - 2, right); column += 1) {
        cells[row][column] = ".";
      }
    }
  }

  function distancePointToRect(x, y, rectangle) {
    var closestX = Math.max(rectangle.x, Math.min(x, rectangle.x + rectangle.width));
    var closestY = Math.max(rectangle.y, Math.min(y, rectangle.y + rectangle.height));
    return Math.hypot(x - closestX, y - closestY);
  }

  function expandEndlessRoute(points) {
    var cells = [];
    var seen = Object.create(null);
    for (var index = 1; index < points.length; index += 1) {
      var from = points[index - 1];
      var to = points[index];
      var distance = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
      var steps = Math.max(1, Math.ceil(distance * 2));
      for (var step = 0; step <= steps; step += 1) {
        var progress = step / steps;
        var column = Math.round(from[0] + (to[0] - from[0]) * progress);
        var row = Math.round(from[1] + (to[1] - from[1]) * progress);
        var key = column + "," + row;
        if (seen[key]) { continue; }
        seen[key] = true;
        cells.push({ column: column, row: row });
      }
    }
    return cells;
  }

  function isBlockedCell(cells, column, row, bossMap) {
    if (row < 0 || row >= cells.length || column < 0 || column >= cells[0].length) { return true; }
    var blocked = ["#", "B", "I", "W"];
    return blocked.indexOf(cells[row][column]) !== -1;
  }

  function cellKey(cell) {
    return cell.column + "," + cell.row;
  }

  // 把互不相连的水塘拆成独立 body。之前把所有 W 当成一个水体，
  // 会用一个覆盖全图的矩形 + 全图波浪去裁剪 100 多个小水塘，2.5D 下每帧 10ms 以上。
  function waterBodiesFor(worldMap, waterCells) {
    if (worldMap._waterBodies && worldMap._waterBodyCount === waterCells.length) {
      return worldMap._waterBodies;
    }
    var byKey = Object.create(null);
    waterCells.forEach(function (cell) {
      byKey[cell.column + "," + cell.row] = cell;
    });
    var seen = Object.create(null);
    var bodies = [];
    waterCells.forEach(function (start) {
      var startKey = start.column + "," + start.row;
      if (seen[startKey]) { return; }
      seen[startKey] = true;
      var stack = [start];
      var cells = [];
      var minX = start.x;
      var minY = start.y;
      var maxX = start.x + start.width;
      var maxY = start.y + start.height;
      while (stack.length) {
        var cell = stack.pop();
        cells.push(cell);
        minX = Math.min(minX, cell.x);
        minY = Math.min(minY, cell.y);
        maxX = Math.max(maxX, cell.x + cell.width);
        maxY = Math.max(maxY, cell.y + cell.height);
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (step) {
          var key = (cell.column + step[0]) + "," + (cell.row + step[1]);
          var next = byKey[key];
          if (!next || seen[key]) { return; }
          seen[key] = true;
          stack.push(next);
        });
      }
      bodies.push({
        cells: cells,
        minX: minX,
        minY: minY,
        maxX: maxX,
        maxY: maxY,
        canvas: null,
        pad: 28
      });
    });
    worldMap._waterBodies = bodies;
    worldMap._waterBodyCount = waterCells.length;
    return bodies;
  }

  function renderWaterBody(mapObject, worldMap, body, murky) {
    var pad = body.pad;
    var canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(body.maxX - body.minX + pad * 2));
    canvas.height = Math.max(1, Math.ceil(body.maxY - body.minY + pad * 2));
    var g = canvas.getContext("2d");
    if (!g) { return canvas; }
    g.translate(-body.minX + pad, -body.minY + pad);
    var k = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
    var stretchY = murky ? 1 / Math.max(0.25, k) : 1;
    mapObject.paintWaterBody(g, worldMap, body.cells, body.minX, body.minY, body.maxX, body.maxY, murky, stretchY);
    body.canvas = canvas;
    body.canvasMurky = murky;
    body.canvasK = k;
    return canvas;
  }

  // BOSS 图的干涸河床同样是静态地面：按水体拆块缓存，避免每帧重画几十个格子。
  function renderDriedBody(mapObject, worldMap, body) {
    // 河床岸壁在 2.5D 下按 1/k 拉高，pad 要比水面更大，否则高俯仰角时岸壁会被裁掉；
    // 外围还要画一圈冲刷土/砾石过渡带，所以留 160px。
    var pad = 160;
    body.driedPad = pad;
    var canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(body.maxX - body.minX + pad * 2));
    canvas.height = Math.max(1, Math.ceil(body.maxY - body.minY + pad * 2));
    var g = canvas.getContext("2d");
    if (!g) { return canvas; }
    g.translate(-body.minX + pad, -body.minY + pad);
    var k = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
    mapObject.paintDriedRiverbed(g, worldMap, body.cells, body.minX, body.minY, body.maxX, body.maxY, k);
    body.driedCanvas = canvas;
    body.driedK = k;
    return canvas;
  }

  var Map = {
    tileSize: Config.tileSize,
    columns: Config.worldWidth / Config.tileSize,
    rows: Config.worldHeight / Config.tileSize,
    legend: Object.freeze({
      ".": "ground",
      "#": "wall",
      "B": "brick",
      "P": "playerSpawn",
      "E": "enemySpawn",
      "I": "identityWall",
      "S": "stonePlatform",
      "W": "water"
    }),

    endlessThemes: ENDLESS_THEMES,

    // 无尽专用：固定 120×80 堡垒骨架。四条外环 / 内环路线贯穿全图；环境只换皮。
    createEndless: function (options) {
      options = options || {};
      var columns = this.columns;
      var rows = this.rows;
      var tile = this.tileSize;
      var level = Math.max(1, Math.floor(Number(options.level) || 1));
      var bossMap = level % 6 === 0;
      var environmentId = options.environmentId;
      var rework = TankGame.ReworkConfig;
      if (!ENDLESS_THEMES[environmentId]) {
        // 回退路径：未传环境（测试/直调）时按固定顺序循环。
        // 主流程传入的是 selectLevelEnvironment 按局洗好的 environmentId（2027-01-02），不走这里。
        var order = rework && rework.endlessEnvironmentOrder ? rework.endlessEnvironmentOrder : ["futureTech"];
        var layer = Math.floor((level - 1) / (rework && rework.endless ? rework.endless.levelsPerEnvironment : 6));
        environmentId = order[layer % order.length] || "futureTech";
      }
      var theme = ENDLESS_THEMES[environmentId] || ENDLESS_THEMES.futureTech;
      var siege = rework && rework.siege;
      var siegeEnabled = Boolean(siege && siege.enabledEnvironments && siege.enabledEnvironments.indexOf(environmentId) !== -1);
      var cells = makeGrid(rows, columns, ".");
      var layoutRandom = createRng(0x5EED2026);
      for (var borderRow = 0; borderRow < rows; borderRow += 1) {
        for (var borderColumn = 0; borderColumn < columns; borderColumn += 1) {
          if (borderRow === 0 || borderRow === rows - 1 || borderColumn === 0 || borderColumn === columns - 1) {
            cells[borderRow][borderColumn] = "#";
          }
        }
      }
      var targetObstacles = Math.floor(columns * rows * 0.125);
      var placedObstacles = 0;
      for (var obstacleTry = 0; obstacleTry < targetObstacles * 12 && placedObstacles < targetObstacles; obstacleTry += 1) {
        var obstacleColumn = 3 + Math.floor(layoutRandom() * (columns - 6));
        var obstacleRow = 3 + Math.floor(layoutRandom() * (rows - 6));
        if (cells[obstacleRow][obstacleColumn] !== ".") { continue; }
        cells[obstacleRow][obstacleColumn] = layoutRandom() < 0.48 ? "B" : "#";
        placedObstacles += 1;
        if (layoutRandom() < 0.42) {
          var direction = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(layoutRandom() * 4)];
          var nextColumn = obstacleColumn + direction[0];
          var nextRow = obstacleRow + direction[1];
          if (cells[nextRow] && cells[nextRow][nextColumn] === ".") {
            cells[nextRow][nextColumn] = layoutRandom() < 0.55 ? "B" : "#";
            placedObstacles += 1;
          }
        }
      }

      var playerCell = { column: 60, row: 72 };
      var arenaCells = { left: 53, right: 66, top: 8, bottom: 17 };
      var bossCell = { column: 60, row: 13 };
      var gateCell = { column: 60, row: 19 };
      var baseCell = { column: 88, row: 25 };
      var turretCell = { column: 91, row: 25 };
      var enemyCells = ENDLESS_ENEMY_CELLS.map(function (cell) { return { column: cell[0], row: cell[1] }; });
      var routes = ENDLESS_ROUTE_POINTS.map(function (definition) {
        var cellsOnRoute = expandEndlessRoute(definition.cells);
        cellsOnRoute.forEach(function (cell) { clearEndlessDisc(cells, [cell.column, cell.row], 1.05); });
        return {
          id: definition.id,
          label: definition.label,
          cells: cellsOnRoute,
          waypoints: definition.cells.map(function (cell) { return { column: cell[0], row: cell[1] }; })
        };
      });
      var clearAnchors = [playerCell, bossCell, gateCell, baseCell, turretCell].concat(enemyCells);
      clearAnchors.forEach(function (cell) {
        var radius = cell === playerCell || cell === baseCell ? 4.5 : (cell === gateCell ? 3 : 2.4);
        clearEndlessDisc(cells, [cell.column, cell.row], radius);
      });
      ENDLESS_KEY_ZONES.forEach(function (zone) {
        var centerColumn = Math.round((zone.left + zone.right) / 2);
        var centerRow = Math.round((zone.top + zone.bottom) / 2);
        clearEndlessDisc(cells, [centerColumn, centerRow], 6.2);
        clearEndlessDisc(cells, [zone.left + 5, centerRow], 3.2);
        clearEndlessDisc(cells, [zone.right - 5, centerRow], 3.2);
      });
      if (siegeEnabled) {
        var reserveCells = siege.reserveCells;
        clearEndlessRectangle(cells, reserveCells.left, reserveCells.top, reserveCells.right, reserveCells.bottom);
      }
      for (var platformRow = arenaCells.top; platformRow <= arenaCells.bottom; platformRow += 1) {
        for (var platformColumn = arenaCells.left; platformColumn <= arenaCells.right; platformColumn += 1) {
          cells[platformRow][platformColumn] = "S";
        }
      }
      cells[playerCell.row][playerCell.column] = "P";
      enemyCells.forEach(function (cell) { cells[cell.row][cell.column] = "E"; });
      cells[bossCell.row][bossCell.column] = "E";

      var routeSet = Object.create(null);
      routes.forEach(function (route) {
        route.cells.forEach(function (cell) { routeSet[cell.column + "," + cell.row] = true; });
      });
      var decorationSeed = ((Number(options.seed) || 1) ^ Math.imul(level, 0x45D9F3B) ^ Math.imul(environmentId.length, 0x27D4EB2D)) >>> 0;
      var decorationRandom = createRng(decorationSeed);
      var decorations = [];
      var decorationTarget = Math.floor(columns * rows * 0.014);
      for (var decorationTry = 0; decorationTry < decorationTarget * 14 && decorations.length < decorationTarget; decorationTry += 1) {
        var decorationColumn = 3 + Math.floor(decorationRandom() * (columns - 6));
        var decorationRow = 3 + Math.floor(decorationRandom() * (rows - 6));
        if (cells[decorationRow][decorationColumn] !== "." || routeSet[decorationColumn + "," + decorationRow]) { continue; }
        var decorationX = (decorationColumn + 0.5) * tile;
        var decorationY = (decorationRow + 0.5) * tile;
        if (decorationRow >= arenaCells.top - 2 && decorationRow <= arenaCells.bottom + 2 &&
            decorationColumn >= arenaCells.left - 2 && decorationColumn <= arenaCells.right + 2) { continue; }
        if (clearAnchors.some(function (cell) { return Math.hypot((cell.column + 0.5) * tile - decorationX, (cell.row + 0.5) * tile - decorationY) < 120; })) { continue; }
        if (siegeEnabled && siege.reserve && decorationX >= siege.reserve.x && decorationX <= siege.reserve.x + siege.reserve.width &&
            decorationY >= siege.reserve.y && decorationY <= siege.reserve.y + siege.reserve.height) { continue; }
        // 2026-12-25 用户反馈：装饰物之间也要留间距，避免木箱压在中继塔基座上叠成组合物。
        if (!decorations.every(function (placed) {
          return Math.hypot(placed.x - decorationX, placed.y - decorationY) >= 86;
        })) { continue; }
        decorations.push({
          x: decorationX,
          y: decorationY,
          kind: theme.decorations[Math.floor(decorationRandom() * theme.decorations.length)],
          scale: 0.72 + decorationRandom() * 0.4,
          environmentId: environmentId
        });
      }

      var worldMap = {
        cells: cells,
        decorations: decorations,
        obstacles: [],
        driedGround: [],
        obstacleGrid: makeGrid(rows, columns, null),
        navigationRevision: 0,
        seed: decorationSeed,
        baseSeed: Number(options.seed) >>> 0,
        generationAttempt: 0,
        usedFallback: false,
        isLargeWorld: true,
        isEndlessLayout: true,
        siegeEnabled: siegeEnabled,
        siegeReserve: siegeEnabled ? Object.assign({}, siege.reserve) : null,
        layoutVersion: ENDLESS_LAYOUT_VERSION,
        environmentId: environmentId,
        endlessTheme: theme,
        terrainStyle: "endless-" + environmentId,
        isBossMap: Boolean(bossMap),
        firePatches: [],
        bossArena: {
          x: arenaCells.left * tile,
          y: arenaCells.top * tile,
          width: (arenaCells.right - arenaCells.left + 1) * tile,
          height: (arenaCells.bottom - arenaCells.top + 1) * tile,
          centerX: (bossCell.column + 0.5) * tile,
          centerY: (bossCell.row + 0.5) * tile
        },
        playerSpawn: this.cellCenter(playerCell),
        bossSpawn: this.cellCenter(bossCell),
        enemySpawns: enemyCells.map(this.cellCenter.bind(this)),
        enemyBaseAnchor: {
          x: (baseCell.column + 0.5) * tile,
          y: (baseCell.row + 0.5) * tile,
          radius: 48,
          column: baseCell.column,
          row: baseCell.row
        },
        baseTurretAnchor: {
          x: (turretCell.column + 0.5) * tile,
          y: (turretCell.row + 0.5) * tile,
          column: turretCell.column,
          row: turretCell.row
        },
        escapeGateAnchor: {
          x: (gateCell.column + 0.5) * tile,
          y: (gateCell.row + 0.5) * tile,
          radius: 80,
          column: gateCell.column,
          row: gateCell.row
        },
        escapeGate: bossMap ? {
          x: (gateCell.column + 0.5) * tile,
          y: (gateCell.row + 0.5) * tile,
          radius: 80,
          open: false,
          locked: true,
          animation: 0,
          column: gateCell.column,
          row: gateCell.row
        } : null,
        keyCandidateZones: ENDLESS_KEY_ZONES.map(function (zone) { return Object.assign({}, zone); }),
        routes: routes,
        key: null
      };
      this.rebuildObstacles(worldMap);
      var validation = this.validate(worldMap);
      if (!validation.valid) {
        for (var clearRow = 1; clearRow < rows - 1; clearRow += 1) {
          for (var clearColumn = 1; clearColumn < columns - 1; clearColumn += 1) {
            if (cells[clearRow][clearColumn] === "#" || cells[clearRow][clearColumn] === "B") { cells[clearRow][clearColumn] = "."; }
          }
        }
        for (var restoreRow = arenaCells.top; restoreRow <= arenaCells.bottom; restoreRow += 1) {
          for (var restoreColumn = arenaCells.left; restoreColumn <= arenaCells.right; restoreColumn += 1) { cells[restoreRow][restoreColumn] = "S"; }
        }
        cells[playerCell.row][playerCell.column] = "P";
        enemyCells.forEach(function (cell) { cells[cell.row][cell.column] = "E"; });
        cells[bossCell.row][bossCell.column] = "E";
        this.rebuildObstacles(worldMap);
        worldMap.usedFallback = true;
      }
      worldMap.enemyBaseSpawnCells = [];
      if (siegeEnabled) {
        siege.spawnPoints.forEach(function (point) {
          var column = Math.floor(point.x / tile);
          var row = Math.floor(point.y / tile);
          worldMap.enemyBaseSpawnCells.push({ x: point.x, y: point.y, column: column, row: row });
        });
      } else {
        var baseSpawnOffsets = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]];
        baseSpawnOffsets.forEach(function (offset) {
          var column = baseCell.column + offset[0];
          var row = baseCell.row + offset[1];
          if (!worldMap.obstacleGrid[row] || worldMap.obstacleGrid[row][column] || cells[row][column] !== ".") { return; }
          if (column === turretCell.column && row === turretCell.row) { return; }
          worldMap.enemyBaseSpawnCells.push({ x: (column + 0.5) * tile, y: (row + 0.5) * tile, column: column, row: row });
        });
      }
      worldMap.keyCandidates = this.getEndlessKeyCandidates(worldMap);
      return worldMap;
    },

    getEndlessKeyCandidates: function (worldMap) {
      if (worldMap._keyCandidateCache) { return worldMap._keyCandidateCache; }
      if (!worldMap.isEndlessLayout) { return []; }
      var tile = this.tileSize;
      var candidates = [];
      var base = worldMap.enemyBaseAnchor || { x: 0, y: 0, radius: 0 };
      var gate = worldMap.escapeGateAnchor;
      var arena = worldMap.bossArena;
      var reserve = worldMap.siegeReserve;
      (worldMap.keyCandidateZones || []).forEach(function (zone) {
        for (var row = zone.top; row <= zone.bottom; row += 1) {
          for (var column = zone.left; column <= zone.right; column += 1) {
            if (worldMap.cells[row] && worldMap.cells[row][column] !== ".") { continue; }
            var x = (column + 0.5) * tile;
            var y = (row + 0.5) * tile;
            if (reserve && x >= reserve.x && x <= reserve.x + reserve.width && y >= reserve.y && y <= reserve.y + reserve.height) { continue; }
            if (Math.hypot(x - worldMap.playerSpawn.x, y - worldMap.playerSpawn.y) < 1200) { continue; }
            if (Math.hypot(x - base.x, y - base.y) < Math.max(300, (base.radius || 0) + 80)) { continue; }
            if ((worldMap.enemySpawns || []).some(function (spawn) { return Math.hypot(x - spawn.x, y - spawn.y) < 110; })) { continue; }
            if (gate && Math.hypot(x - gate.x, y - gate.y) < gate.radius + 80) { continue; }
            if (arena && x >= arena.x - 70 && x <= arena.x + arena.width + 70 && y >= arena.y - 70 && y <= arena.y + arena.height + 70) { continue; }
            candidates.push({ x: x, y: y, column: column, row: row, zoneId: zone.id });
          }
        }
      });
      worldMap._keyCandidateCache = candidates;
      return candidates;
    },

    create: function (options) {
      options = options || {};
      var baseSeed = Number.isFinite(Number(options.seed)) ? Number(options.seed) >>> 0 : 1;
      var level = Math.max(1, Math.floor(Number(options.level) || 1));
      // 2026-12-25：无尽改用专用固定堡垒布局；其它模式继续走原生成器。
      if (options.mode === "endless") {
        options.seed = baseSeed;
        options.level = level;
        return this.createEndless(options);
      }
      var bossMap = Boolean(options.bossMap || options.mode === "brave" ||
        ((options.mode === "endless" || options.mode === "blast") && level % 6 === 0) ||
        (options.mode === "challenge" && level === 3));
      var result = null;
      for (var attempt = 0; attempt < 8; attempt += 1) {
        result = this.generate(baseSeed, level, attempt, false, bossMap);
        if (this.validate(result).valid) { return result; }
      }
      result = this.generate(baseSeed, level, 8, true, bossMap);
      result.usedFallback = true;
      return result;
    },

    generate: function (baseSeed, level, attempt, fallback, bossMap) {
      var columns = this.columns;
      var rows = this.rows;
      var cells = makeGrid(rows, columns, ".");
      var reserved = makeGrid(rows, columns, false);
      var seed = (baseSeed + Math.imul(attempt + 1, 0x9E3779B1)) >>> 0;
      var random = createRng(seed);
      var centerColumn = Math.floor(columns / 2);
      var centerRow = Math.floor(rows / 2);
      var arenaCells = { left: centerColumn - 7, right: centerColumn + 6, top: centerRow - 5, bottom: centerRow + 4 };
      var playerCell = { column: centerColumn, row: rows - 4 };
      var enemyCells = [
        { column: centerColumn - 13, row: rows - 8 },
        { column: centerColumn + 13, row: rows - 8 },
        { column: centerColumn, row: 8 },
        { column: 8, row: centerRow },
        { column: columns - 9, row: centerRow },
        { column: 9, row: rows - 5 },
        { column: columns - 10, row: rows - 5 },
        { column: centerColumn - 7, row: 8 },
        { column: centerColumn + 7, row: 8 },
        { column: 18, row: 12 },
        { column: columns - 19, row: 12 },
        { column: 20, row: 26 },
        { column: columns - 21, row: 26 },
        { column: 20, row: 58 },
        { column: columns - 21, row: 58 }
      ];
      var bossCell = { column: centerColumn, row: centerRow };
      var anchors = [playerCell, bossCell].concat(enemyCells);

      for (var row = 0; row < rows; row += 1) {
        for (var column = 0; column < columns; column += 1) {
          if (row === 0 || row === rows - 1 || column === 0 || column === columns - 1) {
            cells[row][column] = "#";
            reserved[row][column] = true;
          }
        }
      }

      reserveArea(reserved, arenaCells.left - 1, arenaCells.top - 1, arenaCells.right + 1, arenaCells.bottom + 1);
      reserveArea(reserved, 1, 1, columns - 2, 2);
      reserveArea(reserved, centerColumn - 1, 1, centerColumn, rows - 2);
      reserveArea(reserved, 1, centerRow - 1, columns - 2, centerRow);
      anchors.forEach(function (anchor) {
        reserveArea(reserved, anchor.column - 2, anchor.row - 2, anchor.column + 2, anchor.row + 2);
        reserveCorridor(reserved, anchor, bossCell, 2);
        reserveCorridor(reserved, anchor, { column: centerColumn, row: anchor.row }, 2);
      });

      if (!fallback) {
        // Water is placed as complete blobs before walls. This keeps a pool
        // visually continuous instead of letting obstacle placement punch
        // holes through its center.
        var poolCount = 6 + Math.min(4, Math.floor(level / 20));
        var placedPools = 0;
        for (var poolTry = 0; poolTry < poolCount * 24 && placedPools < poolCount; poolTry += 1) {
          var poolColumn = 4 + Math.floor(random() * (columns - 12));
          var poolRow = 5 + Math.floor(random() * (rows - 14));
          var poolWidth = 4 + Math.floor(random() * 4);
          var poolHeight = 3 + Math.floor(random() * 3);
          var candidate = [];
          var candidateValid = true;
          for (var poolRowOffset = 0; poolRowOffset < poolHeight; poolRowOffset += 1) {
            for (var poolColumnOffset = 0; poolColumnOffset < poolWidth; poolColumnOffset += 1) {
              var normalizedX = (poolColumnOffset + 0.5) / poolWidth * 2 - 1;
              var normalizedY = (poolRowOffset + 0.5) / poolHeight * 2 - 1;
              var edgeNoise = hash2(poolColumn + poolColumnOffset, poolRow + poolRowOffset, seed + 191) * 0.28;
              if (normalizedX * normalizedX + normalizedY * normalizedY > 1.18 + edgeNoise) { continue; }
              var waterColumn = poolColumn + poolColumnOffset;
              var waterRow = poolRow + poolRowOffset;
              if (reserved[waterRow][waterColumn] || cells[waterRow][waterColumn] !== ".") {
                candidateValid = false;
                break;
              }
              candidate.push({ column: waterColumn, row: waterRow });
            }
            if (!candidateValid) { break; }
          }
          if (!candidateValid || candidate.length < 8) { continue; }
          candidate.forEach(function (cell) { cells[cell.row][cell.column] = "W"; });
          placedPools += 1;
        }

        var density = Math.min(0.17, 0.09 + level * 0.0025);
        var targetCount = Math.floor(columns * rows * density);
        var placed = 0;
        var nearWater = function (column, row) {
          return [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(function (direction) {
            return cells[row + direction[1]] && cells[row + direction[1]][column + direction[0]] === "W";
          });
        };
        for (var tries = 0; tries < targetCount * 8 && placed < targetCount; tries += 1) {
          var obstacleColumn = 1 + Math.floor(random() * (columns - 2));
          var obstacleRow = 1 + Math.floor(random() * (rows - 2));
          if (reserved[obstacleRow][obstacleColumn] || cells[obstacleRow][obstacleColumn] !== "." ||
              nearWater(obstacleColumn, obstacleRow)) { continue; }
          cells[obstacleRow][obstacleColumn] = random() < 0.46 ? "B" : "#";
          placed += 1;
          if (random() < 0.38) {
            var direction = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(random() * 4)];
            var nextColumn = obstacleColumn + direction[0];
            var nextRow = obstacleRow + direction[1];
            if (!reserved[nextRow][nextColumn] && cells[nextRow][nextColumn] === "." &&
                !nearWater(nextColumn, nextRow)) {
              cells[nextRow][nextColumn] = random() < 0.52 ? "B" : "#";
              placed += 1;
            }
          }
        }

      }

      // A fallback still gets water, but in fixed side pockets away from lanes.
      if (fallback) {
        [[3, 4, 5, 3], [columns - 9, rows - 8, 6, 3], [columns - 15, 10, 5, 3]].forEach(function (poolSpec) {
          for (var fallbackRow = poolSpec[1]; fallbackRow < poolSpec[1] + poolSpec[3]; fallbackRow += 1) {
            for (var fallbackColumn = poolSpec[0]; fallbackColumn < poolSpec[0] + poolSpec[2]; fallbackColumn += 1) {
              if (!reserved[fallbackRow][fallbackColumn] && cells[fallbackRow][fallbackColumn] === ".") {
                cells[fallbackRow][fallbackColumn] = "W";
              }
            }
          }
        });
      }

      // The central arena is a real stone floor, rather than a dashed overlay.
      for (var platformRow = arenaCells.top; platformRow <= arenaCells.bottom; platformRow += 1) {
        for (var platformColumn = arenaCells.left; platformColumn <= arenaCells.right; platformColumn += 1) {
          cells[platformRow][platformColumn] = "S";
        }
      }

      var decorations = [];
      // 2.5D 的装饰物是立牌，比旧的平铺色块更“有东西”，所以密度略降一点，
      // 免得地图上到处是道具、看着乱。种类里自然物占多数，军事道具只是点缀。
      var decorationDensity = bossMap ? 0.025 : 0.010;
      var decorationKinds = bossMap ?
        ["deadGrass", "deadGrass", "scorchedRoot", "scorchedRoot", "rock", "crate", "sandbag", "ammoBox", "rubble", "drum"] :
        ["rock", "rock", "bush", "bush", "deadGrass", "crate", "sandbag", "ammoBox", "drum", "tire", "rubble"];
      for (var decorationIndex = 0; decorationIndex < Math.floor(columns * rows * decorationDensity); decorationIndex += 1) {
        var decorationColumn = 2 + Math.floor(random() * (columns - 4));
        var decorationRow = 3 + Math.floor(random() * (rows - 6));
        if (reserved[decorationRow][decorationColumn] || cells[decorationRow][decorationColumn] !== ".") { continue; }
        decorations.push({
          x: (decorationColumn + 0.5) * this.tileSize,
          y: (decorationRow + 0.5) * this.tileSize,
          kind: decorationKinds[Math.floor(random() * decorationKinds.length)],
          scale: 0.72 + random() * 0.42
        });
      }

      if (bossMap) {
        // 干涸河床两岸补一圈枯草/石头/焦根/碎瓦：让河床和荒地之间有一层“岸上植被”，
        // 而不是一条硬切出来的暗色格子。只做视觉装饰，不参与碰撞。
        var riparianSeen = Object.create(null);
        var riparianCount = 0;
        var riparianKinds = ["deadGrass", "rock", "scorchedRoot", "rubble"];
        var riparianDirections = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (var riparianRow = 3; riparianRow < rows - 3 && riparianCount < 56; riparianRow += 1) {
          for (var riparianColumn = 2; riparianColumn < columns - 2 && riparianCount < 56; riparianColumn += 1) {
            if (cells[riparianRow][riparianColumn] !== "W") { continue; }
            for (var directionIndex = 0; directionIndex < riparianDirections.length && riparianCount < 56; directionIndex += 1) {
              var nextColumn = riparianColumn + riparianDirections[directionIndex][0];
              var nextRow = riparianRow + riparianDirections[directionIndex][1];
              var riparianKey = nextColumn + "," + nextRow;
              if (riparianSeen[riparianKey]) { continue; }
              if (nextRow < 2 || nextRow >= rows - 2 || nextColumn < 2 || nextColumn >= columns - 2) { continue; }
              if (cells[nextRow][nextColumn] !== ".") { continue; }
              if (reserved[nextRow][nextColumn]) { continue; }
              if (random() > 0.22) { continue; }
              riparianSeen[riparianKey] = true;
              decorations.push({
                x: (nextColumn + 0.5) * this.tileSize,
                y: (nextRow + 0.5) * this.tileSize,
                kind: riparianKinds[Math.floor(random() * riparianKinds.length)],
                scale: 0.72 + random() * 0.4
              });
              riparianCount += 1;
            }
          }
        }
      }

      var firePatches = [];
      if (bossMap && !fallback) {
        for (var fireTry = 0; fireTry < 420 && firePatches.length < 22; fireTry += 1) {
          var fireColumn = 2 + Math.floor(random() * (columns - 4));
          var fireRow = 3 + Math.floor(random() * (rows - 6));
          if (reserved[fireRow][fireColumn] || cells[fireRow][fireColumn] !== ".") { continue; }
          var fireX = (fireColumn + 0.5) * this.tileSize;
          var fireY = (fireRow + 0.5) * this.tileSize;
          if (firePatches.some(function (patch) { return Math.hypot(patch.x - fireX, patch.y - fireY) < 82; })) { continue; }
          firePatches.push({ x: fireX, y: fireY, radius: 26 + Math.floor(random() * 10), seed: Math.floor(random() * 100000) });
        }
      }

      cells[2][12] = "B";

      cells[playerCell.row][playerCell.column] = "P";
      enemyCells.forEach(function (cell) { cells[cell.row][cell.column] = "E"; });
      cells[bossCell.row][bossCell.column] = "E";
      var worldMap = {
        cells: cells,
        decorations: decorations,
        obstacles: [],
        driedGround: [],
        obstacleGrid: makeGrid(rows, columns, null),
        navigationRevision: 0,
        seed: seed,
        baseSeed: baseSeed,
        generationAttempt: attempt,
        usedFallback: Boolean(fallback),
        isLargeWorld: true,
        isBossMap: Boolean(bossMap),
        terrainStyle: bossMap ? "battlefield-wasteland" : "pixel-campus",
        firePatches: firePatches,
        bossArena: {
          x: arenaCells.left * this.tileSize,
          y: arenaCells.top * this.tileSize,
          width: (arenaCells.right - arenaCells.left + 1) * this.tileSize,
          height: (arenaCells.bottom - arenaCells.top + 1) * this.tileSize,
          centerX: (centerColumn + 0.5) * this.tileSize,
          centerY: (centerRow + 0.5) * this.tileSize
        },
        playerSpawn: this.cellCenter(playerCell),
        bossSpawn: this.cellCenter(bossCell),
        enemySpawns: enemyCells.map(this.cellCenter.bind(this))
      };
      this.rebuildObstacles(worldMap);
      return worldMap;
    },

    cellCenter: function (cell) {
      return { x: (cell.column + 0.5) * this.tileSize, y: (cell.row + 0.5) * this.tileSize };
    },

    rebuildObstacles: function (worldMap) {
      worldMap.obstacles = [];
      worldMap.obstacleGrid = makeGrid(this.rows, this.columns, null);
      for (var row = 0; row < this.rows; row += 1) {
        for (var column = 0; column < this.columns; column += 1) {
          var kind = worldMap.cells[row][column];
          if (["#", "B", "I", "W"].indexOf(kind) === -1) { continue; }
          var obstacle = {
            x: column * this.tileSize,
            y: row * this.tileSize,
            width: this.tileSize,
            height: this.tileSize,
            kind: kind,
            column: column,
            row: row
          };
          worldMap.obstacles.push(obstacle);
          worldMap.obstacleGrid[row][column] = obstacle;
        }
      }
      worldMap._obstacleGridCount = worldMap.obstacles.length;
    },

    validate: function (worldMap) {
      var start = {
        column: Math.floor(worldMap.playerSpawn.x / this.tileSize),
        row: Math.floor(worldMap.playerSpawn.y / this.tileSize)
      };
      var queue = [start];
      var visited = Object.create(null);
      visited[cellKey(start)] = true;
      for (var index = 0; index < queue.length; index += 1) {
        var current = queue[index];
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (direction) {
          var column = current.column + direction[0];
          var row = current.row + direction[1];
          var next = { column: column, row: row };
          if (!visited[cellKey(next)] && !isBlockedCell(worldMap.cells, column, row)) {
            visited[cellKey(next)] = true;
            queue.push(next);
          }
        });
      }
      var anchorPoints = [worldMap.bossSpawn].concat(worldMap.enemySpawns);
      if (worldMap.enemyBaseAnchor) { anchorPoints.push(worldMap.enemyBaseAnchor); }
      if (worldMap.baseTurretAnchor) { anchorPoints.push(worldMap.baseTurretAnchor); }
      if (worldMap.escapeGateAnchor) { anchorPoints.push(worldMap.escapeGateAnchor); }
      var anchors = anchorPoints.map(function (point) {
        return { column: Math.floor(point.x / this.tileSize), row: Math.floor(point.y / this.tileSize) };
      }, this);
      var allReachable = anchors.every(function (anchor) { return Boolean(visited[cellKey(anchor)]); });
      var arenaClear = this.queryObstacles(worldMap, worldMap.bossArena.x, worldMap.bossArena.y,
        worldMap.bossArena.x + worldMap.bossArena.width - 1, worldMap.bossArena.y + worldMap.bossArena.height - 1).length === 0;
      var minimumReachable = Math.floor(this.columns * this.rows * 0.48);
      var routesClear = true;
      var siegeRoutesClear = true;
      if (worldMap.isEndlessLayout) {
        routesClear = (worldMap.routes || []).length >= 4 && worldMap.routes.every(function (route) {
          return route.cells.length > 0 && route.cells.every(function (cell) { return !isBlockedCell(worldMap.cells, cell.column, cell.row); });
        });
        if (worldMap.siegeEnabled && TankGame.ReworkConfig && TankGame.ReworkConfig.siege) {
          var plannedWalls = TankGame.ReworkConfig.siege.walls || [];
          siegeRoutesClear = worldMap.routes.every(function (route) {
            return route.cells.every(function (cell) {
              var x = (cell.column + 0.5) * this.tileSize;
              var y = (cell.row + 0.5) * this.tileSize;
              return plannedWalls.every(function (wall) {
                return distancePointToRect(x, y, { x: wall.x - wall.width / 2, y: wall.y - wall.height / 2, width: wall.width, height: wall.height }) >= 59.9;
              });
            }, this);
          }, this);
        }
      }
      return {
        valid: allReachable && arenaClear && routesClear && siegeRoutesClear && queue.length >= minimumReachable,
        allReachable: allReachable,
        arenaClear: arenaClear,
        routesClear: routesClear,
        siegeRoutesClear: siegeRoutesClear,
        routeCount: worldMap.routes ? worldMap.routes.length : 0,
        reachableCells: queue.length
      };
    },

    queryObstacles: function (worldMap, minX, minY, maxX, maxY) {
      if (!worldMap.obstacleGrid || worldMap._obstacleGridCount !== worldMap.obstacles.length) {
        return (worldMap.obstacles || []).filter(function (obstacle) {
          return obstacle.x + obstacle.width >= minX && obstacle.x <= maxX &&
            obstacle.y + obstacle.height >= minY && obstacle.y <= maxY;
        });
      }
      var left = Math.max(0, Math.floor(minX / this.tileSize));
      var right = Math.min(this.columns - 1, Math.floor(maxX / this.tileSize));
      var top = Math.max(0, Math.floor(minY / this.tileSize));
      var bottom = Math.min(this.rows - 1, Math.floor(maxY / this.tileSize));
      var result = [];
      for (var row = top; row <= bottom; row += 1) {
        for (var column = left; column <= right; column += 1) {
          var obstacle = worldMap.obstacleGrid[row][column];
          if (obstacle) { result.push(obstacle); }
        }
      }
      return result;
    },

    circleCollides: function (worldMap, circle) {
      if (worldMap.siege && TankGame.SiegeCitadel && TankGame.SiegeCitadel.circleCollides(worldMap, circle)) {
        return true;
      }
      var gate = worldMap.escapeGate;
      if (gate && !gate.open && Math.hypot(circle.x - gate.x, circle.y - gate.y) < gate.radius + (circle.radius || 0)) {
        return true;
      }
      var base = worldMap.enemyBase;
      if (base && !worldMap.siege && base.alive !== false && Math.hypot(circle.x - base.x, circle.y - base.y) < (base.radius || 36) + (circle.radius || 0)) {
        return true;
      }
      return this.queryObstacles(worldMap, circle.x - circle.radius, circle.y - circle.radius,
        circle.x + circle.radius, circle.y + circle.radius).some(function (obstacle) {
        return TankGame.Collision.circleIntersectsRectangle(circle, obstacle);
      });
    },

    findSegmentObstacle: function (worldMap, x1, y1, x2, y2, padding, ignoredObstacles) {
      var dx = x2 - x1;
      var dy = y2 - y1;
      var nearest = null;
      var nearestProgress = Infinity;
      this.queryObstacles(worldMap, Math.min(x1, x2) - padding, Math.min(y1, y2) - padding,
        Math.max(x1, x2) + padding, Math.max(y1, y2) + padding).forEach(function (obstacle) {
        if (obstacle.kind === "W" || (ignoredObstacles && ignoredObstacles.indexOf(obstacle) !== -1) ||
            !TankGame.Collision.segmentIntersectsRectangle(x1, y1, x2, y2, obstacle, padding)) { return; }
        var centerX = obstacle.x + obstacle.width / 2;
        var centerY = obstacle.y + obstacle.height / 2;
        var progress = dx * dx + dy * dy > 0 ? ((centerX - x1) * dx + (centerY - y1) * dy) / (dx * dx + dy * dy) : 0;
        if (progress < nearestProgress) {
          nearest = obstacle;
          nearestProgress = progress;
        }
      });
      return nearest;
    },

    findBreakableWallBetween: function (worldMap, x1, y1, x2, y2, padding) {
      var obstacle = this.findSegmentObstacle(worldMap, x1, y1, x2, y2, padding || 0);
      return obstacle && obstacle.kind === "B" ? obstacle : null;
    },

    removeObstacle: function (worldMap, obstacle) {
      var index = worldMap.obstacles.indexOf(obstacle);
      if (index !== -1) {
        worldMap.obstacles.splice(index, 1);
        worldMap.cells[obstacle.row][obstacle.column] = ".";
        if (worldMap.obstacleGrid && worldMap.obstacleGrid[obstacle.row]) {
          worldMap.obstacleGrid[obstacle.row][obstacle.column] = null;
        }
        worldMap.navigationRevision += 1;
        worldMap._obstacleGridCount = worldMap.obstacles.length;
      }
    },

    draw: function (context, worldMap, bounds, skipObstacles) {
      var self = this;
      this.drawWater(context, worldMap, bounds);
      this.drawDriedGround(context, worldMap, bounds);
      // BOSS 图即使处于平铺镜头（开场动画/按 V 切 2D）也使用 2.5D 立牌装饰，
      // 和勇者模式的墙体/地面保持同一套画风。
      if (!skipObstacles) { this.drawDecorations(context, worldMap, bounds, Boolean(worldMap.isBossMap)); }
      // 2.5D 的石台由 js/battlefield.js 画（石板路 + 台基 + 投影），这里只管平铺。
      if (!skipObstacles) {
        if ((worldMap.isBossMap || worldMap.isEndlessLayout) && TankGame.Battlefield && TankGame.Battlefield.ready &&
            TankGame.Battlefield.drawStonePlatform) {
          TankGame.Battlefield.drawStonePlatform(context, worldMap);
        } else {
          this.drawStonePlatform(context, worldMap);
        }
      }
      if (!skipObstacles) {
        var obstacles = bounds ? this.queryObstacles(worldMap, bounds.left, bounds.top, bounds.right, bounds.bottom) : worldMap.obstacles;
        obstacles.forEach(function (obstacle) {
          if (obstacle.kind !== "W" && obstacle.kind !== "C") { self.drawObstacle(context, obstacle, worldMap); }
        });
      }
      this.drawFirePatches(context, worldMap, bounds);
      this.drawSpawnMarkers(context, worldMap);
    },

    drawOverview: function (context, worldMap, bounds) {
      var self = this;
      var obstacles = this.queryObstacles(worldMap, bounds.left, bounds.top, bounds.right, bounds.bottom);
      context.save();
      context.globalAlpha = 0.88;
      context.fillStyle = worldMap.isBossMap ? "#514b44" : "#717970";
      if (worldMap.bossArena) {
        context.fillRect(worldMap.bossArena.x, worldMap.bossArena.y, worldMap.bossArena.width, worldMap.bossArena.height);
      }
      obstacles.forEach(function (obstacle) {
        if (obstacle.kind === "W") {
          context.fillStyle = worldMap.isBossMap ? "#554238" : "#3d7180";
        } else if (obstacle.kind === "B") {
          context.fillStyle = worldMap.isBossMap ? "#6b4432" : "#8a493d";
        } else if (obstacle.kind === "#" || obstacle.kind === "I") {
          context.fillStyle = worldMap.isBossMap ? "#3d3d3a" : "#6a7778";
        } else {
          context.fillStyle = "#56615e";
        }
        context.fillRect(obstacle.x + 2, obstacle.y + 2, obstacle.width - 4, obstacle.height - 4);
      });
      if (worldMap.bossArena) {
        context.strokeStyle = worldMap.isBossMap ? "#c29a6f" : "#d9e2d4";
        context.lineWidth = 12;
        context.strokeRect(worldMap.bossArena.x, worldMap.bossArena.y, worldMap.bossArena.width, worldMap.bossArena.height);
      }
      context.restore();
    },

    drawFirePatches: function (context, worldMap, bounds) {
      if (!worldMap.isBossMap) { return; }
      var now = performance.now() / 1000;
      var battlefield = TankGame.Battlefield;
      (worldMap.firePatches || []).forEach(function (patch) {
        if (bounds && (patch.x + patch.radius < bounds.left || patch.x - patch.radius > bounds.right || patch.y + patch.radius < bounds.top || patch.y - patch.radius > bounds.bottom)) { return; }
        var pulse = 0.9 + Math.sin(now * 6.6 + patch.seed) * 0.08;
        context.save();
        context.globalAlpha = 0.42;
        context.fillStyle = "#7a2419";
        context.beginPath();
        context.arc(patch.x, patch.y, patch.radius * pulse, 0, Math.PI * 2);
        context.fill();
        context.restore();
        // 预渲染火苗：每处火堆只画 2 张图 + 1 个焦土圈，不再逐帧画 9 条火舌和 shadowBlur。
        if (battlefield && battlefield.drawCachedFire) {
          battlefield.drawCachedFire(context, patch.x, patch.y + patch.radius * 0.16, {
            size: patch.radius * 1.45,
            alpha: 0.9,
            seed: patch.seed,
            time: now
          });
          battlefield.drawCachedFire(context, patch.x + patch.radius * 0.34, patch.y + patch.radius * 0.06, {
            size: patch.radius * 0.82,
            alpha: 0.72,
            seed: patch.seed + 7.3,
            time: now + 0.13
          });
          return;
        }
        for (var flameIndex = 0; flameIndex < 6; flameIndex += 1) {
          var angle = flameIndex * 0.73 + patch.seed;
          var distance = patch.radius * (0.22 + (flameIndex % 4) * 0.15);
          var flameX = patch.x + Math.cos(angle) * distance;
          var flameY = patch.y + Math.sin(angle) * distance;
          var flameHeight = 10 + (flameIndex % 3) * 5 + Math.sin(now * 9 + flameIndex) * 3;
          context.save();
          context.globalAlpha = 0.72;
          context.fillStyle = flameIndex % 2 ? "#ff9a32" : "#ffd166";
          context.beginPath();
          context.moveTo(flameX, flameY + 9);
          context.quadraticCurveTo(flameX - 8, flameY - flameHeight * 0.1, flameX - 1, flameY - flameHeight);
          context.quadraticCurveTo(flameX + 8, flameY - flameHeight * 0.35, flameX, flameY + 9);
          context.fill();
          context.restore();
        }
      });
    },

    drawDriedGround: function (context, worldMap, bounds) {
      var size = this.tileSize;
      (worldMap.driedGround || []).forEach(function (cell) {
        if (bounds && (cell.x + size < bounds.left || cell.x > bounds.right ||
            cell.y + size < bounds.top || cell.y > bounds.bottom)) { return; }
        context.save();
        context.fillStyle = "#a88a4f";
        context.fillRect(cell.x, cell.y, size, size);
        context.fillStyle = "rgba(221, 190, 103, 0.5)";
        context.fillRect(cell.x + 5, cell.y + 7, size - 10, 4);
        context.strokeStyle = "rgba(86, 65, 38, 0.7)";
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(cell.x + 10, cell.y + 18);
        context.lineTo(cell.x + 24, cell.y + 26);
        context.lineTo(cell.x + 17, cell.y + 39);
        context.moveTo(cell.x + 39, cell.y + 22);
        context.lineTo(cell.x + 31, cell.y + 34);
        context.lineTo(cell.x + 46, cell.y + 48);
        context.stroke();
        context.fillStyle = "rgba(231, 207, 126, 0.55)";
        context.fillRect(cell.x + 8, cell.y + 47, 4, 3);
        context.fillRect(cell.x + 42, cell.y + 11, 3, 3);
        context.restore();
      });
    },

    drawWater: function (context, worldMap, bounds) {
      var waterCells = (worldMap.obstacles || []).filter(function (obstacle) {
        return obstacle.kind === "W";
      });
      if (!waterCells.length) { return; }

      var boss = Boolean(worldMap.isBossMap);
      var viewK = TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
      var murky = Boolean(TankGame.View && TankGame.View.isPitched());
      var bodies = waterBodiesFor(worldMap, waterCells);
      var view = bounds || { left: 0, top: 0, right: Config.worldWidth, bottom: Config.worldHeight };
      for (var index = 0; index < bodies.length; index += 1) {
        var body = bodies[index];
        var pad = boss ? (body.driedPad || 160) : body.pad;
        var left = body.minX - pad;
        var top = body.minY - pad;
        if (body.maxX + pad < view.left || body.minX - pad > view.right ||
            body.maxY + pad < view.top || body.minY - pad > view.bottom) {
          continue;
        }
        var canvas;
        if (boss) {
          canvas = body.driedCanvas && body.driedK === viewK
            ? body.driedCanvas
            : renderDriedBody(this, worldMap, body);
        } else {
          canvas = body.canvas && body.canvasMurky === murky && body.canvasK === viewK
            ? body.canvas
            : renderWaterBody(this, worldMap, body, murky);
        }
        var sx = Math.max(0, Math.floor(view.left - left));
        var sy = Math.max(0, Math.floor(view.top - top));
        var sw = Math.min(canvas.width - sx, Math.ceil(view.right - left) - sx);
        var sh = Math.min(canvas.height - sy, Math.ceil(view.bottom - top) - sy);
        if (sw <= 0 || sh <= 0) { continue; }
        context.drawImage(canvas, sx, sy, sw, sh, left + sx, top + sy, sw, sh);
      }
    },

    paintWaterBody: function (context, worldMap, waterCells, minX, minY, maxX, maxY, murky, stretchY) {
      var size = this.tileSize;
      var cells = worldMap.cells;
      var detail = stretchY || 1;
      var waterAt = function (column, row) {
        return cells[row] && cells[row][column] === "W";
      };

      // Paint the whole water body as one clipped surface. Internal cell edges
      // never receive a bank or a separate wave line, so adjacent cells merge.
      context.save();
      context.beginPath();
      waterCells.forEach(function (cell) {
        context.rect(cell.x - 0.5, cell.y - 0.5, size + 1, size + 1);
      });
      context.clip();
      var gradient = context.createLinearGradient(0, minY, 0, maxY);
      if (murky) {
        // 2.5D 战场：水塘是浑浊的墨绿，不是泳池蓝
        gradient.addColorStop(0, "#3a5148");
        gradient.addColorStop(0.5, "#263d38");
        gradient.addColorStop(1, "#192c2b");
      } else {
        gradient.addColorStop(0, "#2d89a5");
        gradient.addColorStop(0.5, "#176e90");
        gradient.addColorStop(1, "#0d5274");
      }
      context.fillStyle = murky ? "#142725" : "#0b4668";
      context.fillRect(minX - 2, minY - 2, maxX - minX + 4, maxY - minY + 4);
      context.fillStyle = gradient;
      context.fillRect(minX - 2, minY - 2, maxX - minX + 4, maxY - minY + 4);

      context.lineCap = "round";
      var waveStep = 28 * detail;
      var waveIndex = 0;
      for (var waveY = Math.floor(minY / waveStep) * waveStep + 12 * detail; waveY <= maxY + 8 * detail; waveY += waveStep) {
        var strongWave = waveIndex % 2 === 0;
        context.strokeStyle = murky
          ? (strongWave ? "rgba(154, 186, 166, 0.20)" : "rgba(110, 146, 132, 0.16)")
          : (strongWave ? "rgba(170, 235, 229, 0.28)" : "rgba(94, 190, 205, 0.22)");
        context.lineWidth = (strongWave ? 2.2 : 1.5) * detail;
        context.beginPath();
        for (var waveX = minX - 12; waveX <= maxX + 12; waveX += 8) {
          var rippleY = waveY + Math.sin((waveX + worldMap.seed * 0.13 + waveY * 0.4) * 0.075) * 3.2 * detail;
          if (waveX === minX - 12) { context.moveTo(waveX, rippleY); } else { context.lineTo(waveX, rippleY); }
        }
        context.stroke();
        waveIndex += 1;
      }
      context.fillStyle = murky ? "rgba(154, 178, 156, 0.12)" : "rgba(211, 244, 225, 0.18)";
      waterCells.forEach(function (cell) {
        if (hash2(cell.column, cell.row, worldMap.seed + 313) > 0.58) {
          context.fillRect(cell.x + 14, cell.y + 11 * detail, 14, 2 * detail);
          context.fillRect(cell.x + 33, cell.y + 11 * detail, 7, 2 * detail);
        }
      });
      context.restore();

      var bankDepth = function (column, row, salt) {
        return (8 + Math.round(hash2(column, row, worldMap.seed + salt) * 5)) * detail;
      };
      var drawHorizontalBank = function (cell, top) {
        var edgeY = cell.y + (top ? 0 : size);
        var direction = top ? 1 : -1;
        var points = [];
        for (var offset = 0; offset <= size; offset += 10) {
          points.push({
            x: cell.x + offset,
            y: edgeY + direction * bankDepth(cell.column * 7 + offset, cell.row, 701)
          });
        }
        context.fillStyle = "#34382f";
        context.beginPath();
        context.moveTo(cell.x, edgeY - direction * 3 * detail);
        context.lineTo(cell.x + size, edgeY - direction * 3 * detail);
        for (var index = points.length - 1; index >= 0; index -= 1) { context.lineTo(points[index].x, points[index].y); }
        context.closePath();
        context.fill();
        context.fillStyle = "#756449";
        context.beginPath();
        context.moveTo(cell.x, edgeY - direction * detail);
        context.lineTo(cell.x + size, edgeY - direction * detail);
        for (var inner = points.length - 1; inner >= 0; inner -= 1) {
          context.lineTo(points[inner].x, points[inner].y - direction * 4 * detail);
        }
        context.closePath();
        context.fill();
        context.strokeStyle = murky ? "rgba(132, 148, 116, 0.45)" : "rgba(177, 231, 211, 0.58)";
        context.lineWidth = 2.5 * detail;
        context.beginPath();
        points.forEach(function (point, pointIndex) {
          if (pointIndex === 0) { context.moveTo(point.x, point.y); } else { context.lineTo(point.x, point.y); }
        });
        context.stroke();
      };
      var drawVerticalBank = function (cell, left) {
        var edgeX = cell.x + (left ? 0 : size);
        var direction = left ? 1 : -1;
        var points = [];
        for (var offset = 0; offset <= size; offset += 10) {
          points.push({
            x: edgeX + direction * bankDepth(cell.column, cell.row * 7 + offset, 907),
            y: cell.y + offset
          });
        }
        context.fillStyle = "#34382f";
        context.beginPath();
        context.moveTo(edgeX - direction * 3 * detail, cell.y);
        context.lineTo(edgeX - direction * 3 * detail, cell.y + size);
        for (var index = points.length - 1; index >= 0; index -= 1) { context.lineTo(points[index].x, points[index].y); }
        context.closePath();
        context.fill();
        context.fillStyle = "#756449";
        context.beginPath();
        context.moveTo(edgeX - direction * detail, cell.y);
        context.lineTo(edgeX - direction * detail, cell.y + size);
        for (var inner = points.length - 1; inner >= 0; inner -= 1) {
          context.lineTo(points[inner].x - direction * 4 * detail, points[inner].y);
        }
        context.closePath();
        context.fill();
        context.strokeStyle = "rgba(177, 231, 211, 0.52)";
        context.lineWidth = 2.5 * detail;
        context.beginPath();
        points.forEach(function (point, pointIndex) {
          if (pointIndex === 0) { context.moveTo(point.x, point.y); } else { context.lineTo(point.x, point.y); }
        });
        context.stroke();
      };

      context.save();
      context.lineJoin = "round";
      waterCells.forEach(function (cell) {
        if (!waterAt(cell.column, cell.row - 1)) { drawHorizontalBank(cell, true); }
        if (!waterAt(cell.column + 1, cell.row)) { drawVerticalBank(cell, false); }
        if (!waterAt(cell.column, cell.row + 1)) { drawHorizontalBank(cell, false); }
        if (!waterAt(cell.column - 1, cell.row)) { drawVerticalBank(cell, true); }
      });
      context.restore();
    },

    paintDriedRiverbed: function (context, worldMap, waterCells, minX, minY, maxX, maxY, viewK) {
      var size = this.tileSize;
      var cells = worldMap.cells;
      var isRiver = function (column, row) { return cells[row] && cells[row][column] === "W"; };
      var hash = function (column, row, salt) { return hash2(column, row, (worldMap.seed || 0) + salt); };
      // 河床是地面，但岸壁是竖直面：2.5D 下按 1/k 补回纵向高度，不然岸壁会被压成一条线。
      var detail = viewK && viewK < 0.999 ? 1 / Math.max(0.25, viewK) : 1;
      var width = maxX - minX;
      var height = maxY - minY;
      var seed = (worldMap.seed || 0) % 97;

      // 1) 外圈软阴影：宽描边把河床“压”进地面，避免看起来像一块浮起来的木板。
      context.save();
      context.lineJoin = "round";
      context.beginPath();
      waterCells.forEach(function (cell) { context.rect(cell.x, cell.y, size, size); });
      context.strokeStyle = "rgba(6, 5, 4, 0.10)";
      context.lineWidth = 24;
      context.stroke();
      context.strokeStyle = "rgba(6, 5, 4, 0.06)";
      context.lineWidth = 42;
      context.stroke();
      context.restore();

      // 1.5) 河岸外围过渡带：冲刷土、砾石、泥斑、小石子和岸顶枯草。
      //      河床本身是格子硬边，靠这一圈把边界“化开”，和荒地接上。
      context.save();
      waterCells.forEach(function (cell) {
        var edges = [];
        if (!isRiver(cell.column, cell.row - 1)) { edges.push([0, -1]); }
        if (!isRiver(cell.column, cell.row + 1)) { edges.push([0, 1]); }
        if (!isRiver(cell.column - 1, cell.row)) { edges.push([-1, 0]); }
        if (!isRiver(cell.column + 1, cell.row)) { edges.push([1, 0]); }
        edges.forEach(function (edge, edgeIndex) {
          // 宽而软的土色光斑
          for (var halo = 0; halo < 3; halo += 1) {
            var along = hash(cell.column * 7 + halo, cell.row * 5 - edgeIndex, 1101) * size;
            var reach = 24 + hash(cell.column + halo, cell.row + halo, 1102) * 58;
            var haloX = cell.x + (edge[0] === 0 ? along : (edge[0] > 0 ? size + reach : -reach));
            var haloY = cell.y + (edge[1] === 0 ? along : (edge[1] > 0 ? size + reach : -reach));
            var haloRadius = 24 + hash(cell.column - halo, cell.row + halo, 1103) * 52;
            var haloGradient = context.createRadialGradient(haloX, haloY, haloRadius * 0.08, haloX, haloY, haloRadius);
            haloGradient.addColorStop(0, halo % 2 ? "rgba(52, 44, 36, 0.1)" : "rgba(96, 82, 64, 0.07)");
            haloGradient.addColorStop(0.55, "rgba(66, 57, 47, 0.05)");
            haloGradient.addColorStop(1, "rgba(66, 57, 47, 0)");
            context.fillStyle = haloGradient;
            context.fillRect(haloX - haloRadius, haloY - haloRadius, haloRadius * 2, haloRadius * 2);
          }
          // 砾石/泥斑
          for (var patch = 0; patch < 3; patch += 1) {
            var patchAlong = hash(cell.column * 3 + patch, cell.row * 7 - edgeIndex, 1104) * size;
            var patchReach = 8 + hash(cell.column + patch, cell.row + patch, 1105) * 38;
            var patchX = cell.x + (edge[0] === 0 ? patchAlong : (edge[0] > 0 ? size + patchReach : -patchReach));
            var patchY = cell.y + (edge[1] === 0 ? patchAlong : (edge[1] > 0 ? size + patchReach : -patchReach));
            var patchRadius = 4 + hash(cell.column - patch, cell.row + patch, 1106) * 14;
            context.fillStyle = hash(cell.column + patch, cell.row - patch, 1107) > 0.5
              ? "rgba(112, 98, 78, 0.12)" : "rgba(54, 46, 38, 0.14)";
            context.beginPath();
            context.ellipse(patchX, patchY, patchRadius, patchRadius * 0.62, 0, 0, Math.PI * 2);
            context.fill();
          }
          // 小石子
          for (var stone = 0; stone < 4; stone += 1) {
            var stoneAlong = hash(cell.column * 11 + stone, cell.row * 13 - edgeIndex, 1108) * size;
            var stoneReach = 4 + hash(cell.column + stone, cell.row + stone, 1109) * 30;
            var stoneX = cell.x + (edge[0] === 0 ? stoneAlong : (edge[0] > 0 ? size + stoneReach : -stoneReach));
            var stoneY = cell.y + (edge[1] === 0 ? stoneAlong : (edge[1] > 0 ? size + stoneReach : -stoneReach));
            var stoneRadius = 0.8 + hash(cell.column - stone, cell.row + stone, 1110) * 2.2;
            context.fillStyle = "rgba(10, 8, 6, 0.28)";
            context.beginPath();
            context.ellipse(stoneX + 0.6, stoneY + 0.7, stoneRadius, stoneRadius * 0.6, 0, 0, Math.PI * 2);
            context.fill();
            context.fillStyle = hash(cell.column + stone, cell.row - stone, 1111) > 0.5
              ? "rgba(148, 134, 110, 0.32)" : "rgba(92, 80, 64, 0.3)";
            context.beginPath();
            context.ellipse(stoneX, stoneY, stoneRadius, stoneRadius * 0.55, 0, 0, Math.PI * 2);
            context.fill();
          }
          // 岸顶枯草：只在上岸外侧
          if (edge[1] < 0) {
            for (var tuft = 0; tuft < 3; tuft += 1) {
              var tuftX = cell.x + 6 + hash(cell.column * 17 + tuft, cell.row - edgeIndex, 1112) * (size - 12);
              var tuftHeight = 4 + hash(cell.column + tuft, cell.row + tuft, 1113) * 7;
              context.strokeStyle = "rgba(92, 78, 58, 0.38)";
              context.lineWidth = 0.9;
              context.lineCap = "round";
              context.beginPath();
              context.moveTo(tuftX, cell.y - 2);
              context.quadraticCurveTo(tuftX + 2, cell.y - 2 - tuftHeight * 0.5, tuftX + 3, cell.y - 2 - tuftHeight);
              context.stroke();
            }
          }
        });
      });
      context.restore();

      // 2) 河床表面：整体压暗的湿泥/灰烬，不再用亮棕色和方格面板。
      context.save();
      context.beginPath();
      waterCells.forEach(function (cell) { context.rect(cell.x, cell.y, size, size); });
      context.clip();
      // 河床不是另一套材质：直接复用荒地的碎石/土块底纹，再压一层冷湿泥色。
      // 这样近看有同样的颗粒，远看只是“同一种土被水冲低了一块”。
      var groundPattern = TankGame.Battlefield && TankGame.Battlefield.patterns
        ? TankGame.Battlefield.patterns.wasteland
        : null;
      if (groundPattern) {
        context.fillStyle = groundPattern;
        context.fillRect(minX - 2, minY - 2, width + 4, height + 4);
        context.fillStyle = "rgba(26, 30, 32, 0.42)";
        context.fillRect(minX - 2, minY - 2, width + 4, height + 4);
        context.fillStyle = "rgba(60, 52, 42, 0.12)";
        context.fillRect(minX - 2, minY - 2, width + 4, height + 4);
      } else {
        context.fillStyle = "#34312c";
        context.fillRect(minX - 2, minY - 2, width + 4, height + 4);
      }

      // 整体压暗：上沿和近岸都收一点，河床才不会出现一条亮边。
      var surfaceShade = context.createLinearGradient(0, minY, 0, maxY);
      surfaceShade.addColorStop(0, "rgba(10, 8, 6, 0.22)");
      surfaceShade.addColorStop(0.25, "rgba(10, 8, 6, 0.08)");
      surfaceShade.addColorStop(0.7, "rgba(10, 8, 6, 0.04)");
      surfaceShade.addColorStop(1, "rgba(10, 8, 6, 0.14)");
      context.fillStyle = surfaceShade;
      context.fillRect(minX, minY, width, height);

      // 大块泥斑/灰烬：低频色块，和荒地的焦土同一色域。
      for (var patch = 0; patch < 24; patch += 1) {
        var patchX = minX + hash(patch, 1, 1001) * width;
        var patchY = minY + hash(patch, 2, 1001) * height;
        var patchRadius = 18 + hash(patch, 3, 1001) * 54;
        var patchTone = hash(patch, 4, 1001);
        var patchGradient = context.createRadialGradient(patchX, patchY, patchRadius * 0.08, patchX, patchY, patchRadius);
        if (patchTone > 0.58) {
          patchGradient.addColorStop(0, "rgba(78, 66, 52, 0.24)");
          patchGradient.addColorStop(1, "rgba(78, 66, 52, 0)");
        } else if (patchTone > 0.3) {
          patchGradient.addColorStop(0, "rgba(28, 23, 18, 0.3)");
          patchGradient.addColorStop(1, "rgba(28, 23, 18, 0)");
        } else {
          patchGradient.addColorStop(0, "rgba(104, 100, 92, 0.13)");
          patchGradient.addColorStop(1, "rgba(104, 100, 92, 0)");
        }
        context.fillStyle = patchGradient;
        context.fillRect(patchX - patchRadius, patchY - patchRadius, patchRadius * 2, patchRadius * 2);
      }

      // 河心：沿长轴一条更暗的湿痕，读成“水走过后留下的沟”。
      var horizontal = width >= height;
      var span = horizontal ? width : height;
      var across = horizontal ? height : width;
      var center = horizontal ? (minY + maxY) / 2 : (minX + maxX) / 2;
      var steps = Math.max(10, Math.floor(span / 32));
      context.lineCap = "round";
      context.lineJoin = "round";
      for (var pass = 0; pass < 3; pass += 1) {
        context.strokeStyle = pass === 0 ? "rgba(14, 11, 9, 0.1)" :
          (pass === 1 ? "rgba(10, 8, 6, 0.06)" : "rgba(6, 5, 4, 0.16)");
        context.lineWidth = Math.max(6, across * (pass === 0 ? 0.46 : (pass === 1 ? 0.24 : 0.1)));
        context.beginPath();
        for (var step = 0; step <= steps; step += 1) {
          var t = step / steps;
          var along = (horizontal ? minX : minY) + t * span;
          var wobble = Math.sin(t * Math.PI * 2.4 + seed * 0.7 + pass) * across * 0.12 +
            (hash(step, pass, 1002) - 0.5) * across * 0.06;
          var x = horizontal ? along : center + wobble;
          var y = horizontal ? center + wobble : along;
          if (step === 0) { context.moveTo(x, y); } else { context.lineTo(x, y); }
        }
        context.stroke();
      }

      // 河心窄沟北侧受光：让最深的那条沟有一道细亮边，层次更清楚。
      context.strokeStyle = "rgba(120, 104, 84, 0.08)";
      context.lineWidth = 1.2;
      context.beginPath();
      for (var edgeStep = 0; edgeStep <= steps; edgeStep += 1) {
        var edgeT = edgeStep / steps;
        var edgeAlong = (horizontal ? minX : minY) + edgeT * span;
        var edgeWobble = Math.sin(edgeT * Math.PI * 2.4 + seed * 0.7 + 2) * across * 0.12 +
          (hash(edgeStep, 2, 1002) - 0.5) * across * 0.06;
        var edgeX = horizontal ? edgeAlong : center + edgeWobble;
        var edgeY = horizontal ? center + edgeWobble - 1.6 : edgeAlong - 1.6;
        if (edgeStep === 0) { context.moveTo(edgeX, edgeY); } else { context.lineTo(edgeX, edgeY); }
      }
      context.stroke();

      // 河床里的浅色沉积条：和深色主沟拉开明度，读成“沟里有滩”。
      for (var bar = 0; bar < 5; bar += 1) {
        var barX = minX + width * (0.18 + hash(bar, 1, 1040) * 0.64);
        var barY = minY + height * (0.22 + hash(bar, 2, 1040) * 0.56);
        var barLength = (horizontal ? width : height) * (0.1 + hash(bar, 3, 1040) * 0.16);
        var barWidth = (horizontal ? height : width) * (0.035 + hash(bar, 4, 1040) * 0.045);
        context.save();
        context.translate(barX, barY);
        if (!horizontal) { context.rotate(Math.PI / 2); }
        context.fillStyle = "rgba(118, 102, 82, 0.08)";
        context.beginPath();
        context.ellipse(0, 0, barLength, barWidth, 0, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = "rgba(6, 5, 4, 0.1)";
        context.lineWidth = 1;
        context.stroke();
        context.restore();
      }

      // 干裂泥板：不规则多边形，替代原来“木纹”式的长折线。
      var plateCount = Math.max(8, Math.min(28, Math.floor(width * height / 9000)));
      for (var plate = 0; plate < plateCount; plate += 1) {
        var plateX = minX + hash(plate, 11, 1003) * width;
        var plateY = minY + hash(plate, 12, 1003) * height;
        var plateRadius = 14 + hash(plate, 13, 1003) * 26;
        var sides = 5 + Math.floor(hash(plate, 14, 1003) * 3);
        context.beginPath();
        for (var side = 0; side < sides; side += 1) {
          var angle = (side / sides) * Math.PI * 2 + hash(plate, 20 + side, 1003) * 0.4;
          var radius = plateRadius * (0.68 + hash(plate, 30 + side, 1003) * 0.5);
          var platePointX = plateX + Math.cos(angle) * radius;
          var platePointY = plateY + Math.sin(angle) * radius * 0.72;
          if (side === 0) { context.moveTo(platePointX, platePointY); } else { context.lineTo(platePointX, platePointY); }
        }
        context.closePath();
        context.fillStyle = "rgba(70, 58, 45, 0.08)";
        context.fill();
        context.strokeStyle = "rgba(12, 9, 7, 0.34)";
        context.lineWidth = 1.3;
        context.stroke();
      }

      // 短裂纹：从泥板缝隙里分叉，深色主缝 + 一侧浅色断口。
      var crackCount = Math.max(14, Math.min(56, Math.floor(width * height / 5000)));
      for (var crack = 0; crack < crackCount; crack += 1) {
        var crackX = minX + hash(crack, 41, 1004) * width;
        var crackY = minY + hash(crack, 42, 1004) * height;
        var crackAngle = hash(crack, 43, 1004) * Math.PI * 2;
        var crackSegments = 2 + Math.floor(hash(crack, 44, 1004) * 3);
        var crackPoints = [{ x: crackX, y: crackY }];
        for (var segment = 1; segment <= crackSegments; segment += 1) {
          crackAngle += (hash(crack, 50 + segment, 1004) - 0.5) * 1.6;
          var segmentLength = 5 + hash(crack, 60 + segment, 1004) * 12;
          crackX += Math.cos(crackAngle) * segmentLength;
          crackY += Math.sin(crackAngle) * segmentLength * 0.72;
          crackPoints.push({ x: crackX, y: crackY });
        }
        context.strokeStyle = "rgba(10, 8, 6, 0.38)";
        context.lineWidth = 1.1 + hash(crack, 45, 1004) * 0.9;
        context.beginPath();
        crackPoints.forEach(function (point, index) {
          if (index === 0) { context.moveTo(point.x, point.y); } else { context.lineTo(point.x, point.y); }
        });
        context.stroke();
        context.strokeStyle = "rgba(132, 116, 94, 0.12)";
        context.lineWidth = 0.8;
        context.beginPath();
        crackPoints.forEach(function (point, index) {
          if (index === 0) { context.moveTo(point.x + 0.9, point.y + 0.9); } else { context.lineTo(point.x + 0.9, point.y + 0.9); }
        });
        context.stroke();
      }

      // 碎石/灰渣：暗影 + 受光面。
      var pebbleCount = Math.max(18, Math.min(80, Math.floor(width * height / 3200)));
      for (var pebble = 0; pebble < pebbleCount; pebble += 1) {
        var pebbleX = minX + hash(pebble, 71, 1005) * width;
        var pebbleY = minY + hash(pebble, 72, 1005) * height;
        var pebbleRadius = 0.9 + hash(pebble, 73, 1005) * 2.6;
        context.fillStyle = "rgba(10, 8, 6, 0.36)";
        context.beginPath();
        context.ellipse(pebbleX + 0.7, pebbleY + 0.8, pebbleRadius, pebbleRadius * 0.62, 0, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = hash(pebble, 74, 1005) > 0.5 ? "rgba(132, 118, 96, 0.3)" : "rgba(78, 68, 55, 0.34)";
        context.beginPath();
        context.ellipse(pebbleX, pebbleY, pebbleRadius, pebbleRadius * 0.56, 0, 0, Math.PI * 2);
        context.fill();
      }

      // 四边内圈 AO + 中心微亮：边缘暗、中心亮，凹陷感才立得住。
      var northAO = context.createLinearGradient(0, minY, 0, minY + 38 * detail);
      northAO.addColorStop(0, "rgba(4, 3, 2, 0.34)");
      northAO.addColorStop(0.55, "rgba(4, 3, 2, 0.12)");
      northAO.addColorStop(1, "rgba(4, 3, 2, 0)");
      context.fillStyle = northAO;
      context.fillRect(minX, minY, width, 38 * detail);

      var southAO = context.createLinearGradient(0, maxY, 0, maxY - 24 * detail);
      southAO.addColorStop(0, "rgba(4, 3, 2, 0.28)");
      southAO.addColorStop(0.55, "rgba(4, 3, 2, 0.1)");
      southAO.addColorStop(1, "rgba(4, 3, 2, 0)");
      context.fillStyle = southAO;
      context.fillRect(minX, maxY - 24 * detail, width, 24 * detail);

      var westAO = context.createLinearGradient(minX, 0, minX + 22 * detail, 0);
      westAO.addColorStop(0, "rgba(4, 3, 2, 0.24)");
      westAO.addColorStop(1, "rgba(4, 3, 2, 0)");
      context.fillStyle = westAO;
      context.fillRect(minX, minY, 22 * detail, height);

      var eastAO = context.createLinearGradient(maxX, 0, maxX - 22 * detail, 0);
      eastAO.addColorStop(0, "rgba(4, 3, 2, 0.24)");
      eastAO.addColorStop(1, "rgba(4, 3, 2, 0)");
      context.fillStyle = eastAO;
      context.fillRect(maxX - 22 * detail, minY, 22 * detail, height);

      var centerLight = context.createRadialGradient(
        (minX + maxX) / 2, (minY + maxY) / 2, 0,
        (minX + maxX) / 2, (minY + maxY) / 2, Math.max(width, height) * 0.38);
      centerLight.addColorStop(0, "rgba(120, 104, 82, 0.07)");
      centerLight.addColorStop(0.6, "rgba(110, 94, 74, 0.03)");
      centerLight.addColorStop(1, "rgba(100, 86, 68, 0)");
      context.fillStyle = centerLight;
      context.fillRect(minX, minY, width, height);
      context.restore();

      // 2.5) 岸边侵蚀：在格子边缘外侧撒一圈不规则泥/灰，打散矩形的硬轮廓。
      context.save();
      waterCells.forEach(function (cell) {
        var edges = [];
        if (!isRiver(cell.column, cell.row - 1)) { edges.push([0, -1]); }
        if (!isRiver(cell.column, cell.row + 1)) { edges.push([0, 1]); }
        if (!isRiver(cell.column - 1, cell.row)) { edges.push([-1, 0]); }
        if (!isRiver(cell.column + 1, cell.row)) { edges.push([1, 0]); }
        edges.forEach(function (edge, edgeIndex) {
          var blobCount = 2 + Math.floor(hash(cell.column + edgeIndex, cell.row - edgeIndex, 1011) * 3);
          for (var blob = 0; blob < blobCount; blob += 1) {
            var along = hash(cell.column * 7 + blob, cell.row * 5 - blob, 1012) * size;
            var outward = 6 + hash(cell.column + blob, cell.row + blob, 1013) * 20;
            var blobX = cell.x + (edge[0] === 0 ? along : (edge[0] > 0 ? size + outward : -outward));
            var blobY = cell.y + (edge[1] === 0 ? along : (edge[1] > 0 ? size + outward : -outward));
            var blobRadius = 10 + hash(cell.column - blob, cell.row + blob, 1014) * 16;
            context.fillStyle = "rgba(40, 33, 27, 0.26)";
            context.beginPath();
            context.ellipse(blobX, blobY, blobRadius, blobRadius * 0.62, 0, 0, Math.PI * 2);
            context.fill();
            if (hash(cell.column + blob, cell.row - blob, 1015) > 0.55) {
              context.fillStyle = "rgba(108, 96, 78, 0.08)";
              context.beginPath();
              context.ellipse(blobX - 1, blobY - 1, blobRadius * 0.7, blobRadius * 0.4, 0, 0, Math.PI * 2);
              context.fill();
            }
          }
        });
      });
      context.restore();

      // 3) 河岸：北岸是相机能看见的远岸，做成有沉积层/冲沟/水线的土坡；
      //    南/东/西只做窄的侵蚀土坎，避免又变成一圈硬边框。
      context.save();
      context.lineJoin = "round";

      // 3.1 南/东/西：内侧压一道近岸阴影，外侧只留 1px 土唇。
      //    这样能看出“岸边有落差”，又不会像浅色土坡那样连成木框。
      waterCells.forEach(function (cell) {
        if (!isRiver(cell.column, cell.row + 1)) {
          var southGrad = context.createLinearGradient(0, cell.y + size, 0, cell.y + size - 10 * detail);
          southGrad.addColorStop(0, "rgba(4, 3, 2, 0.4)");
          southGrad.addColorStop(0.55, "rgba(4, 3, 2, 0.16)");
          southGrad.addColorStop(1, "rgba(4, 3, 2, 0)");
          context.fillStyle = southGrad;
          context.fillRect(cell.x, cell.y + size - 10 * detail, size, 10 * detail);
          context.strokeStyle = "rgba(4, 3, 2, 0.18)";
          context.lineWidth = 1.2 * detail;
          context.beginPath();
          for (var offsetS = 0; offsetS <= size; offsetS += 8) {
            var worldXS = cell.x + offsetS;
            var waveS = (Math.sin(worldXS * 0.11 + seed) * 1.4 +
              Math.sin(worldXS * 0.041 + 1.2) * 2.4) * detail;
            var innerYS = cell.y + size - 10 * detail + waveS;
            if (offsetS === 0) { context.moveTo(worldXS, innerYS); }
            else { context.lineTo(worldXS, innerYS); }
          }
          context.stroke();
          context.strokeStyle = "rgba(140, 120, 94, 0.12)";
          context.lineWidth = 1;
          context.beginPath();
          context.moveTo(cell.x, cell.y + size + 1);
          context.lineTo(cell.x + size, cell.y + size + 1);
          context.stroke();
        }
        if (!isRiver(cell.column - 1, cell.row)) {
          var westGrad = context.createLinearGradient(cell.x, 0, cell.x + 8 * detail, 0);
          westGrad.addColorStop(0, "rgba(4, 3, 2, 0.34)");
          westGrad.addColorStop(1, "rgba(4, 3, 2, 0)");
          context.fillStyle = westGrad;
          context.fillRect(cell.x, cell.y, 8 * detail, size);
          context.strokeStyle = "rgba(140, 120, 94, 0.1)";
          context.lineWidth = 1;
          context.beginPath();
          context.moveTo(cell.x - 1, cell.y);
          context.lineTo(cell.x - 1, cell.y + size);
          context.stroke();
        }
        if (!isRiver(cell.column + 1, cell.row)) {
          var eastGrad = context.createLinearGradient(cell.x + size, 0, cell.x + size - 8 * detail, 0);
          eastGrad.addColorStop(0, "rgba(4, 3, 2, 0.34)");
          eastGrad.addColorStop(1, "rgba(4, 3, 2, 0)");
          context.fillStyle = eastGrad;
          context.fillRect(cell.x + size - 8 * detail, cell.y, 8 * detail, size);
          context.strokeStyle = "rgba(140, 120, 94, 0.1)";
          context.lineWidth = 1;
          context.beginPath();
          context.moveTo(cell.x + size + 1, cell.y);
          context.lineTo(cell.x + size + 1, cell.y + size);
          context.stroke();
        }
      });

      // 3.2 北岸：可见土坡 + 沉积层 + 冲沟 + 干水线 + 岸脚阴影。
      waterCells.forEach(function (cell) {
        if (isRiver(cell.column, cell.row - 1)) { return; }
        var topPoints = [];
        var bottomPoints = [];
        var bandPoints = [[], [], []];
        var maxDepth = 0;
        for (var offset = 0; offset <= size; offset += 6) {
          var worldX = cell.x + offset;
          var faceDepth = (40 + (Math.sin(worldX * 0.032 + seed * 0.7) * 0.5 + 0.5) * 20) * detail;
          var wave = (Math.sin(worldX * 0.11 + seed) * 2.2 +
            Math.sin(worldX * 0.041 + 1.6) * 4.2 +
            (hash(worldX, 0, 1017) - 0.5) * 2.4) * detail;
          maxDepth = Math.max(maxDepth, faceDepth);
          topPoints.push({ x: worldX, y: cell.y });
          bottomPoints.push({ x: worldX, y: cell.y + faceDepth + wave });
          for (var band = 0; band < 3; band += 1) {
            var bandT = 0.28 + band * 0.22;
            bandPoints[band].push({
              x: worldX,
              y: cell.y + (faceDepth + wave) * bandT + Math.sin(worldX * 0.09 + band * 1.7) * 1.6 * detail
            });
          }
        }
        var traceBank = function () {
          context.beginPath();
          context.moveTo(topPoints[0].x, topPoints[0].y);
          topPoints.forEach(function (point) { context.lineTo(point.x, point.y); });
          for (var pointIndex = bottomPoints.length - 1; pointIndex >= 0; pointIndex -= 1) {
            context.lineTo(bottomPoints[pointIndex].x, bottomPoints[pointIndex].y);
          }
          context.closePath();
        };
        var bankGradient = context.createLinearGradient(0, cell.y, 0, cell.y + maxDepth + 8 * detail);
        bankGradient.addColorStop(0, "#6a5945");
        bankGradient.addColorStop(0.08, "#4a3b2d");
        bankGradient.addColorStop(0.45, "#241c16");
        bankGradient.addColorStop(1, "#0f0b08");
        context.fillStyle = bankGradient;
        traceBank();
        context.fill();

        // 沉积层/冲沟/水线/碎石都裁在岸坡里。
        context.save();
        traceBank();
        context.clip();
        var bandColors = ["rgba(170, 148, 112, 0.14)", "rgba(96, 76, 54, 0.18)", "rgba(40, 30, 22, 0.22)"];
        for (var bandIndex = 0; bandIndex < 3; bandIndex += 1) {
          context.strokeStyle = bandColors[bandIndex];
          context.lineWidth = (2 + bandIndex) * detail;
          context.beginPath();
          bandPoints[bandIndex].forEach(function (point, pointIndex) {
            if (pointIndex === 0) { context.moveTo(point.x, point.y); }
            else { context.lineTo(point.x, point.y); }
          });
          context.stroke();
        }
        for (var rill = 0; rill < 4; rill += 1) {
          var startX = cell.x + 6 + hash(cell.column, cell.row * 7 + rill, 1018) * (size - 12);
          var drift = (hash(cell.column + rill, cell.row, 1019) - 0.5) * 10 * detail;
          context.strokeStyle = "rgba(8, 6, 5, 0.26)";
          context.lineWidth = 1 + hash(cell.column, cell.row + rill, 1020) * 1.2;
          context.beginPath();
          context.moveTo(startX, cell.y + 1);
          context.quadraticCurveTo(startX + drift * 0.4, cell.y + maxDepth * 0.5, startX + drift, cell.y + maxDepth * 0.95);
          context.stroke();
          context.strokeStyle = "rgba(150, 130, 100, 0.09)";
          context.lineWidth = 0.7;
          context.beginPath();
          context.moveTo(startX + 0.8, cell.y + 1);
          context.quadraticCurveTo(startX + drift * 0.4 + 0.8, cell.y + maxDepth * 0.5, startX + drift + 0.8, cell.y + maxDepth * 0.95);
          context.stroke();
        }
        context.strokeStyle = "rgba(178, 168, 148, 0.11)";
        context.lineWidth = 1.2 * detail;
        context.beginPath();
        bandPoints[1].forEach(function (point, pointIndex) {
          var lineY = point.y - 1.5 * detail;
          if (pointIndex === 0) { context.moveTo(point.x, lineY); }
          else { context.lineTo(point.x, lineY); }
        });
        context.stroke();
        for (var stone = 0; stone < 4; stone += 1) {
          var stoneX = cell.x + 8 + hash(cell.column, cell.row * 11 + stone, 1021) * (size - 16);
          var stoneT = 0.3 + hash(cell.column + stone, cell.row, 1022) * 0.55;
          var stoneY = cell.y + maxDepth * stoneT;
          var stoneR = 1.4 + hash(cell.column - stone, cell.row + stone, 1023) * 2.6;
          context.fillStyle = "rgba(12, 9, 7, 0.34)";
          context.beginPath();
          context.ellipse(stoneX + 0.6, stoneY + 0.7, stoneR, stoneR * 0.6, 0, 0, Math.PI * 2);
          context.fill();
          context.fillStyle = "rgba(140, 124, 100, 0.32)";
          context.beginPath();
          context.ellipse(stoneX, stoneY, stoneR, stoneR * 0.55, 0, 0, Math.PI * 2);
          context.fill();
        }
        // 岸脚暗带：土坡底和河床地面之间有一道更深的湿泥。
        context.strokeStyle = "rgba(4, 3, 2, 0.22)";
        context.lineWidth = 6 * detail;
        context.beginPath();
        bottomPoints.forEach(function (point, pointIndex) {
          if (pointIndex === 0) { context.moveTo(point.x, point.y); }
          else { context.lineTo(point.x, point.y); }
        });
        context.stroke();
        context.restore();

        // 岸顶：地面侧的薄阴影 + 极淡的受光边 + 几根枯草，打散直线。
        context.fillStyle = "rgba(8, 6, 5, 0.16)";
        context.fillRect(cell.x, cell.y - 2 * detail, size, 2 * detail);
        context.strokeStyle = "rgba(140, 120, 94, 0.14)";
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(cell.x, cell.y + 0.5);
        context.lineTo(cell.x + size, cell.y + 0.5);
        context.stroke();

        // 岸顶不规则的地面唇：用荒地同材质盖住直线岸顶，下缘做成波浪，
        // 读成被水冲塌的土唇，而不是一条笔直的亮边。
        var lipPoints = [];
        for (var lipOffset = 0; lipOffset <= size; lipOffset += 6) {
          var lipX = cell.x + lipOffset;
          var lipWave = (Math.sin(lipX * 0.09 + seed * 1.3) * 1.4 +
            Math.sin(lipX * 0.033 + 2.1) * 2.2 +
            (hash(lipX, cell.row, 1038) - 0.5) * 1.4) * detail;
          lipPoints.push({ x: lipX, y: cell.y + 1.5 * detail + lipWave });
        }
        context.save();
        context.beginPath();
        context.moveTo(cell.x, cell.y - 3 * detail);
        context.lineTo(cell.x + size, cell.y - 3 * detail);
        for (var lipIndex = lipPoints.length - 1; lipIndex >= 0; lipIndex -= 1) {
          context.lineTo(lipPoints[lipIndex].x, lipPoints[lipIndex].y);
        }
        context.closePath();
        context.clip();
        context.fillStyle = groundPattern || "#4a3b2d";
        context.fillRect(cell.x, cell.y - 4 * detail, size, 10 * detail);
        context.restore();
        context.strokeStyle = "rgba(8, 6, 5, 0.24)";
        context.lineWidth = 1.2 * detail;
        context.beginPath();
        lipPoints.forEach(function (point, pointIndex) {
          if (pointIndex === 0) { context.moveTo(point.x, point.y); }
          else { context.lineTo(point.x, point.y); }
        });
        context.stroke();

        for (var tuft = 0; tuft < 2; tuft += 1) {
          var tuftX = cell.x + 6 + hash(cell.column, cell.row * 13 + tuft, 1028) * (size - 12);
          var tuftHeight = 4 + hash(cell.column + tuft, cell.row, 1029) * 6;
          context.strokeStyle = "rgba(92, 78, 58, 0.42)";
          context.lineWidth = 0.9;
          context.lineCap = "round";
          context.beginPath();
          context.moveTo(tuftX, cell.y + 1);
          context.quadraticCurveTo(tuftX + 2, cell.y - tuftHeight * 0.5, tuftX + 3, cell.y - tuftHeight);
          context.stroke();
        }

        // 岸顶碎土：沿直线撒几块小土块，打断笔直的岸线。
        for (var clod = 0; clod < 5; clod += 1) {
          var clodX = cell.x + 4 + hash(cell.column * 19 + clod, cell.row, 1030) * (size - 8);
          var clodY = cell.y + (hash(cell.column + clod, cell.row + clod, 1031) - 0.5) * 3 * detail;
          var clodRadius = 1.5 + hash(cell.column - clod, cell.row + clod, 1032) * 3;
          context.fillStyle = "rgba(10, 8, 6, 0.3)";
          context.beginPath();
          context.ellipse(clodX + 0.6, clodY + 0.7, clodRadius, clodRadius * 0.6, 0, 0, Math.PI * 2);
          context.fill();
          context.fillStyle = hash(cell.column + clod, cell.row - clod, 1033) > 0.5
            ? "rgba(122, 104, 82, 0.5)" : "rgba(82, 70, 54, 0.5)";
          context.beginPath();
          context.ellipse(clodX, clodY, clodRadius, clodRadius * 0.55, 0, 0, Math.PI * 2);
          context.fill();
        }

        // 岸脚碎石：让土坡底边和河床地面之间有过渡，不是一条硬切线。
        for (var gravel = 0; gravel < 3; gravel += 1) {
          var gravelIndex = Math.floor(hash(cell.column * 23 + gravel, cell.row, 1034) * bottomPoints.length);
          var gravelBase = bottomPoints[gravelIndex] || bottomPoints[0];
          var gravelX = gravelBase.x + (hash(cell.column + gravel, cell.row + gravel, 1035) - 0.5) * 8;
          var gravelY = gravelBase.y + 1 + hash(cell.column - gravel, cell.row + gravel, 1036) * 4 * detail;
          var gravelRadius = 0.9 + hash(cell.column + gravel, cell.row - gravel, 1037) * 2;
          context.fillStyle = "rgba(10, 8, 6, 0.28)";
          context.beginPath();
          context.ellipse(gravelX + 0.5, gravelY + 0.6, gravelRadius, gravelRadius * 0.6, 0, 0, Math.PI * 2);
          context.fill();
          context.fillStyle = "rgba(132, 116, 94, 0.3)";
          context.beginPath();
          context.ellipse(gravelX, gravelY, gravelRadius, gravelRadius * 0.55, 0, 0, Math.PI * 2);
          context.fill();
        }

        // 岸脚阴影：沿不规则底边压两条软边。
        context.strokeStyle = "rgba(6, 5, 4, 0.26)";
        context.lineWidth = 10 * detail;
        context.beginPath();
        bottomPoints.forEach(function (point, pointIndex) {
          if (pointIndex === 0) { context.moveTo(point.x, point.y); }
          else { context.lineTo(point.x, point.y); }
        });
        context.stroke();
        context.strokeStyle = "rgba(6, 5, 4, 0.14)";
        context.lineWidth = 20 * detail;
        context.stroke();
      });
      context.restore();
    },

    drawStonePlatform: function (context, worldMap) {
      var arena = worldMap.bossArena;
      var size = this.tileSize;
      context.save();
      context.fillStyle = "#26312f";
      context.fillRect(arena.x - 3, arena.y + 6, arena.width + 6, arena.height + 5);
      context.fillStyle = worldMap.isBossMap ? "#514b44" : "#717970";
      context.fillRect(arena.x, arena.y, arena.width, arena.height);
      context.fillStyle = worldMap.isBossMap ? "#84786a" : "#9da095";
      context.fillRect(arena.x + 5, arena.y + 5, arena.width - 10, arena.height - 10);
      for (var row = 0; row < arena.height / size; row += 1) {
        for (var column = 0; column < arena.width / size; column += 1) {
          var tileX = arena.x + column * size;
          var tileY = arena.y + row * size;
          var tone = hash2(column, row, worldMap.seed + 71);
          context.fillStyle = tone > 0.66 ? "rgba(230, 224, 198, 0.16)" : "rgba(48, 57, 54, 0.08)";
          context.fillRect(tileX + 8, tileY + 8, size - 16, size - 16);
          context.strokeStyle = "rgba(46, 54, 51, 0.42)";
          context.lineWidth = 2;
          context.beginPath();
          context.moveTo(tileX + 1, tileY + size - 2);
          context.lineTo(tileX + size - 2, tileY + size - 2);
          context.moveTo(tileX + size - 2, tileY + 2);
          context.lineTo(tileX + size - 2, tileY + size - 2);
          context.stroke();
          context.strokeStyle = "rgba(246, 241, 215, 0.44)";
          context.beginPath();
          context.moveTo(tileX + 4, tileY + 3);
          context.lineTo(tileX + size - 4, tileY + 3);
          context.moveTo(tileX + 3, tileY + 4);
          context.lineTo(tileX + 3, tileY + size - 5);
          context.stroke();
          if (tone < (worldMap.isBossMap ? 0.64 : 0.32)) {
            context.strokeStyle = worldMap.isBossMap ? "rgba(42, 29, 24, 0.8)" : "rgba(54, 61, 57, 0.42)";
            context.lineWidth = 2;
            context.beginPath();
            context.moveTo(tileX + 14, tileY + 19);
            context.lineTo(tileX + 20, tileY + 25);
            context.lineTo(tileX + 17, tileY + 34);
            context.lineTo(tileX + 27, tileY + 41);
            context.stroke();
          }
        }
      }
      context.strokeStyle = worldMap.isBossMap ? "rgba(211, 165, 108, 0.42)" : "rgba(231, 237, 224, 0.75)";
      context.lineWidth = 3;
      context.strokeRect(arena.x + 4.5, arena.y + 4.5, arena.width - 9, arena.height - 9);
      context.strokeStyle = worldMap.isBossMap ? "rgba(31, 23, 20, 0.86)" : "rgba(29, 37, 35, 0.6)";
      context.lineWidth = 5;
      context.strokeRect(arena.x + 1.5, arena.y + 1.5, arena.width - 3, arena.height - 3);
      context.restore();
    },

    decorationSpriteCache: {},

    drawDecorations: function (context, worldMap, bounds, billboard) {
      var self = this;
      (worldMap.decorations || []).forEach(function (decoration) {
        if (bounds && (decoration.x < bounds.left - 48 || decoration.x > bounds.right + 48 ||
            decoration.y < bounds.top - 48 || decoration.y > bounds.bottom + 48)) { return; }
        self.drawDecoration(context, decoration, worldMap, Boolean(billboard));
      });
    },

    queryDecorations: function (worldMap, bounds) {
      var margin = 48;
      return (worldMap.decorations || []).filter(function (decoration) {
        return !bounds || (decoration.x >= bounds.left - margin && decoration.x <= bounds.right + margin &&
          decoration.y >= bounds.top - margin && decoration.y <= bounds.bottom + margin);
      });
    },

    decorationDepth: function (decoration) {
      return decoration.y + (DECOR_BASE[decoration.kind] || 14) * (decoration.scale || 1);
    },

    drawDecoration: function (context, decoration, worldMap, billboard) {
      // 2.5D 用 battlefield.js 的写实立牌（有材质、有体积、接地阴影在正确位置）；
      // 2D 平铺继续用下面的旧矢量装饰，两边互不影响。
      if (billboard && TankGame.Battlefield && TankGame.Battlefield.drawDecoration &&
          TankGame.Battlefield.hasDecorationArt(decoration.kind) &&
          TankGame.Battlefield.drawDecoration(context, decoration)) {
        return;
      }
      var scale = decoration.scale || 1;
      var base = DECOR_BASE[decoration.kind] || 14;
      var k = billboard && TankGame.View && TankGame.View.isPitched() ? TankGame.View.k : 1;
      var anchorY = decoration.y + base * scale;

      // 接地阴影单独画在地面层，替代原来每个装饰物 5–7px 的 shadowBlur。
      context.save();
      context.globalAlpha = 0.30;
      context.fillStyle = "#0b100c";
      context.beginPath();
      context.ellipse(decoration.x, anchorY, 15 * scale, 5.5 * scale, 0, 0, Math.PI * 2);
      context.fill();
      context.restore();

      context.save();
      if (billboard && k < 0.999) {
        // 立牌：底部锚在地面，纵向反向拉伸抵消世界的 scale(1,k)。
        context.translate(decoration.x, anchorY);
        context.scale(scale, scale / k);
        context.translate(0, -base);
      } else {
        context.translate(decoration.x, decoration.y);
        context.scale(scale, scale);
      }

      var sprite = this.getDecorationSprite(decoration.kind);
      if (sprite) {
        context.drawImage(sprite.canvas, -sprite.anchorX, -sprite.anchorY);
      } else {
        this.paintDecorationShape(context, decoration.kind);
      }
      context.restore();
    },

    getDecorationSprite: function (kind) {
      var key = kind || "barrel";
      if (this.decorationSpriteCache[key]) { return this.decorationSpriteCache[key]; }
      if (typeof document === "undefined" || !document.createElement) { return null; }
      var canvas = document.createElement("canvas");
      canvas.width = 80;
      canvas.height = 80;
      var spriteContext = canvas.getContext("2d");
      if (!spriteContext) { return null; }
      spriteContext.translate(40, 60);
      this.paintDecorationShape(spriteContext, key);
      var sprite = { canvas: canvas, anchorX: 40, anchorY: 60 };
      this.decorationSpriteCache[key] = sprite;
      return sprite;
    },

    paintDecorationShape: function (context, kind) {
      if (kind === "rock") {
        context.fillStyle = "#202a29";
        context.beginPath();
        context.moveTo(-19, 13); context.lineTo(-16, -7); context.lineTo(-4, -16);
        context.lineTo(8, -14); context.lineTo(19, -3); context.lineTo(14, 14);
        context.lineTo(-4, 17); context.closePath(); context.fill();
        context.fillStyle = "#52605a";
        context.beginPath();
        context.moveTo(-13, -5); context.lineTo(-4, -12); context.lineTo(7, -10);
        context.lineTo(12, -2); context.lineTo(4, 3); context.lineTo(-7, 2); context.closePath(); context.fill();
        context.fillStyle = "rgba(181, 191, 169, 0.48)";
        context.fillRect(-7, -9, 8, 3);
        context.fillRect(5, -5, 5, 3);
      } else if (kind === "bush") {
        context.fillStyle = "#112b20";
        context.beginPath(); context.arc(-10, 3, 13, 0, Math.PI * 2); context.arc(7, 1, 15, 0, Math.PI * 2); context.arc(0, -9, 12, 0, Math.PI * 2); context.fill();
        context.fillStyle = "#2f6338";
        context.beginPath(); context.arc(-9, 0, 8, 0, Math.PI * 2); context.arc(3, -8, 8, 0, Math.PI * 2); context.arc(10, 4, 8, 0, Math.PI * 2); context.fill();
        context.fillStyle = "#68a047";
        context.fillRect(-9, -8, 5, 3); context.fillRect(1, -14, 5, 3); context.fillRect(7, -1, 5, 3);
        context.fillStyle = "rgba(9, 34, 21, 0.8)";
        context.fillRect(-14, 8, 25, 5);
      } else if (kind === "deadGrass") {
        context.strokeStyle = "#9e845e";
        context.lineWidth = 3;
        context.beginPath();
        context.moveTo(-14, 15); context.lineTo(-7, -14);
        context.moveTo(-4, 16); context.lineTo(1, -19);
        context.moveTo(5, 15); context.lineTo(13, -13);
        context.moveTo(12, 15); context.lineTo(19, -7);
        context.stroke();
      } else if (kind === "scorchedRoot") {
        context.strokeStyle = "#3a2922";
        context.lineWidth = 5;
        context.beginPath();
        context.moveTo(-3, 18); context.lineTo(-5, -4); context.lineTo(-19, -19);
        context.moveTo(-5, 0); context.lineTo(10, -17);
        context.moveTo(-4, 8); context.lineTo(15, 1);
        context.stroke();
      } else if (kind === "crate") {
        context.fillStyle = "#573b2c"; context.fillRect(-16, -16, 32, 32);
        context.fillStyle = "#8f5f3d"; context.fillRect(-13, -13, 26, 26);
        context.strokeStyle = "#d39a5f"; context.lineWidth = 2; context.strokeRect(-13, -13, 26, 26);
        context.strokeStyle = "rgba(48, 30, 23, 0.8)"; context.lineWidth = 4;
        context.beginPath(); context.moveTo(-12, -12); context.lineTo(12, 12); context.moveTo(12, -12); context.lineTo(-12, 12); context.stroke();
        context.fillStyle = "rgba(245, 183, 104, 0.4)"; context.fillRect(-11, -11, 7, 3); context.fillRect(5, 5, 6, 3);
      } else if (kind === "sandbag") {
        context.fillStyle = "#4b4128";
        context.beginPath();
        context.ellipse(-9, 4, 10, 7, 0, 0, Math.PI * 2);
        context.ellipse(9, 4, 10, 7, 0, 0, Math.PI * 2);
        context.ellipse(0, -5, 10, 7, 0, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = "#8d7d51";
        context.beginPath();
        context.ellipse(-9, 3, 8, 5, 0, 0, Math.PI * 2);
        context.ellipse(9, 3, 8, 5, 0, 0, Math.PI * 2);
        context.ellipse(0, -6, 8, 5, 0, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = "rgba(214, 200, 152, 0.28)";
        context.fillRect(-13, -8, 9, 2);
        context.fillRect(4, -8, 9, 2);
      } else if (kind === "ammoBox") {
        context.fillStyle = "#2c3323";
        context.fillRect(-15, -11, 30, 22);
        context.fillStyle = "#4d5636";
        context.fillRect(-13, -9, 26, 18);
        context.strokeStyle = "#7d8660";
        context.lineWidth = 2;
        context.strokeRect(-13, -9, 26, 18);
        context.fillStyle = "#9aa07a";
        context.fillRect(-9, -5, 18, 2);
        context.fillRect(-9, -1, 12, 1.5);
      } else if (kind === "drum") {
        context.fillStyle = "#241f18";
        context.beginPath();
        context.arc(0, 0, 12, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = "#6b5a42";
        context.beginPath();
        context.arc(0, 0, 10, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = "#3a3026";
        context.lineWidth = 2;
        context.beginPath();
        context.arc(0, 0, 6, 0, Math.PI * 2);
        context.stroke();
        context.fillStyle = "rgba(226, 220, 186, 0.18)";
        context.fillRect(-9, -6, 4, 12);
      } else if (kind === "tire") {
        context.fillStyle = "#171a14";
        context.beginPath();
        context.ellipse(0, 0, 15, 11, 0, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = "#2e312a";
        context.beginPath();
        context.ellipse(0, 0, 10, 7, 0, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = "#101208";
        context.beginPath();
        context.ellipse(0, 0, 5, 3.5, 0, 0, Math.PI * 2);
        context.fill();
      } else if (kind === "rubble") {
        context.fillStyle = "rgba(40, 36, 26, 0.34)";
        context.beginPath();
        context.ellipse(0, 4, 17, 8, 0, 0, Math.PI * 2);
        context.fill();
        context.fillStyle = "#4a4d41";
        context.beginPath();
        context.moveTo(-14, 6); context.lineTo(-9, -5); context.lineTo(0, -2); context.lineTo(3, 7);
        context.closePath();
        context.fill();
        context.fillStyle = "#6e7260";
        context.beginPath();
        context.moveTo(0, 8); context.lineTo(5, -7); context.lineTo(14, -3); context.lineTo(15, 8);
        context.closePath();
        context.fill();
        context.fillStyle = "rgba(214, 210, 184, 0.26)";
        context.fillRect(-7, -4, 6, 2);
        context.fillRect(6, -6, 6, 2);
      } else {
        context.fillStyle = "#5a3829"; context.fillRect(-17, -12, 34, 24);
        context.fillStyle = "#9b6546"; context.fillRect(-15, -10, 30, 20);
        context.strokeStyle = "#ddb075"; context.lineWidth = 2; context.strokeRect(-14, -9, 28, 18);
        context.strokeStyle = "rgba(55, 35, 26, 0.8)";
        context.beginPath(); context.moveTo(-8, -9); context.lineTo(-8, 9); context.moveTo(0, -9); context.lineTo(0, 9); context.moveTo(8, -9); context.lineTo(8, 9); context.stroke();
        context.fillStyle = "#d9a06b"; context.fillRect(-12, -7, 4, 3); context.fillRect(0, -7, 4, 3); context.fillRect(8, -7, 4, 3);
      }
    },

    drawBossFence: function (context, obstacle, breakable) {
      var x = obstacle.x;
      var y = obstacle.y;
      var size = this.tileSize;
      context.save();
      context.shadowColor = "rgba(0, 0, 0, 0.7)";
      context.shadowBlur = 0;
      context.shadowOffsetX = 5;
      context.shadowOffsetY = 7;
      context.fillStyle = "#241c19";
      context.fillRect(x + 3, y + 7, size - 4, size - 5);
      context.shadowColor = "transparent";
      if (breakable) {
        context.fillStyle = "#6d4930";
        context.fillRect(x + 5, y + 5, size - 10, size - 11);
        context.strokeStyle = "#c18a52";
        context.lineWidth = 4;
        context.beginPath();
        context.moveTo(x + 9, y + 52); context.lineTo(x + 20, y + 8);
        context.moveTo(x + 30, y + 54); context.lineTo(x + 35, y + 6);
        context.moveTo(x + 50, y + 52); context.lineTo(x + 46, y + 8);
        context.stroke();
        context.strokeStyle = "rgba(39, 26, 20, 0.8)";
        context.lineWidth = 3;
        context.beginPath();
        context.moveTo(x + 4, y + 22); context.lineTo(x + 56, y + 29);
        context.moveTo(x + 4, y + 40); context.lineTo(x + 56, y + 34);
        context.stroke();
        context.strokeStyle = "rgba(236, 179, 105, 0.5)";
        context.lineWidth = 1.5;
        context.strokeRect(x + 7, y + 7, size - 14, size - 14);
      } else {
        context.fillStyle = "#3d4545";
        context.fillRect(x + 6, y + 6, size - 12, size - 12);
        context.strokeStyle = "#9da6a2";
        context.lineWidth = 4;
        context.beginPath();
        context.moveTo(x + 10, y + 54); context.lineTo(x + 10, y + 6);
        context.moveTo(x + 30, y + 54); context.lineTo(x + 30, y + 6);
        context.moveTo(x + 50, y + 54); context.lineTo(x + 50, y + 6);
        context.stroke();
        context.strokeStyle = "#202827";
        context.lineWidth = 4;
        context.beginPath();
        context.moveTo(x + 5, y + 18); context.lineTo(x + 55, y + 18);
        context.moveTo(x + 5, y + 39); context.lineTo(x + 55, y + 39);
        context.stroke();
        context.strokeStyle = "rgba(223, 233, 222, 0.42)";
        context.lineWidth = 1.5;
        context.strokeRect(x + 7, y + 7, size - 14, size - 14);
      }
      context.restore();
    },

    drawObstacle: function (context, obstacle, worldMap) {
      var x = obstacle.x;
      var y = obstacle.y;
      var size = this.tileSize;
      context.save();
      if (worldMap && worldMap.isBossMap && ["#", "B", "I"].indexOf(obstacle.kind) !== -1) {
        // BOSS 图不再画平面栅栏：和普通/挑战/无尽一样走 battlefield 的 2.5D 墙体
        // （顶面 + 朝南立面 + 墙脚枯根 + 接地投影）。battlefield 未就绪时保留旧画法兜底。
        if (TankGame.Battlefield && TankGame.Battlefield.ready && TankGame.Battlefield.drawObstacle) {
          context.restore();
          TankGame.Battlefield.drawObstacle(context, obstacle, worldMap);
          return;
        }
        context.restore();
        this.drawBossFence(context, obstacle, obstacle.kind === "B");
        return;
      }
      // 斜俯视的墙体厚度由 js/battlefield.js 统一绘制；这里只负责平铺顶面。
      if (obstacle.kind === "#") {
        context.shadowColor = "rgba(0, 0, 0, 0.6)"; context.shadowBlur = 0; context.shadowOffsetX = 5; context.shadowOffsetY = 6;
        context.fillStyle = "#253137"; context.fillRect(x + 2, y + 4, size - 4, size - 4);
        context.shadowColor = "transparent";
        context.fillStyle = "#9aa6a7"; context.fillRect(x + 2, y + 2, size - 4, size - 7);
        context.fillStyle = "#5e6c70"; context.fillRect(x + 7, y + 9, size - 14, size - 16);
        context.fillStyle = "#77868a"; context.fillRect(x + 10, y + 12, size - 20, 4);
        context.strokeStyle = "rgba(232, 245, 241, 0.72)"; context.lineWidth = 2;
        context.strokeRect(x + 3.5, y + 3.5, size - 7, size - 8);
        context.strokeStyle = "rgba(29, 42, 46, 0.65)"; context.lineWidth = 2;
        context.strokeRect(x + 7.5, y + 9.5, size - 15, size - 17);
        context.strokeStyle = "rgba(194, 210, 207, 0.5)";
        context.beginPath(); context.moveTo(x + 16, y + 25); context.lineTo(x + 26, y + 17); context.moveTo(x + 35, y + 41); context.lineTo(x + 47, y + 30); context.stroke();
      } else if (obstacle.kind === "B") {
        context.fillStyle = "rgba(37, 25, 22, 0.68)"; context.fillRect(x + 4, y + 8, size - 2, size - 4);
        context.fillStyle = "#773b30"; context.fillRect(x + 3, y + 3, size - 7, size - 7);
        context.fillStyle = "#ad5a43"; context.fillRect(x + 6, y + 6, size - 13, size - 13);
        context.fillStyle = "rgba(225, 132, 88, 0.5)"; context.fillRect(x + 7, y + 7, size - 15, 4);
        context.strokeStyle = "#e18b61"; context.lineWidth = 2; context.strokeRect(x + 4.5, y + 4.5, size - 10, size - 10);
        context.strokeStyle = "rgba(82, 38, 31, 0.85)"; context.lineWidth = 3;
        context.beginPath();
        context.moveTo(x + 5, y + 30); context.lineTo(x + 55, y + 30);
        context.moveTo(x + 30, y + 5); context.lineTo(x + 30, y + 30);
        context.moveTo(x + 12, y + 55); context.lineTo(x + 12, y + 31);
        context.moveTo(x + 45, y + 55); context.lineTo(x + 45, y + 31);
        context.stroke();
        context.fillStyle = "rgba(69, 35, 30, 0.42)"; context.fillRect(x + 9, y + 16, 6, 3); context.fillRect(x + 35, y + 42, 9, 3);
      } else if (obstacle.kind === "S") {
        context.fillStyle = "#3d4745";
        context.fillRect(x + 1, y + 1, size - 2, size - 2);
        context.fillStyle = "#9a9d95";
        context.fillRect(x + 5, y + 5, size - 10, size - 10);
        context.strokeStyle = "rgba(241, 238, 216, 0.3)";
        context.lineWidth = 2;
        context.strokeRect(x + 7, y + 7, size - 14, size - 14);
        context.fillStyle = "rgba(57, 66, 63, 0.2)";
        context.fillRect(x + 14, y + 20, 14, 3);
        context.fillRect(x + 35, y + 40, 10, 3);
      } else if (obstacle.kind === "W") {
        var cells = worldMap && worldMap.cells;
        var row = obstacle.row;
        var column = obstacle.column;
        var waterAt = function (nextColumn, nextRow) {
          return cells && cells[nextRow] && cells[nextRow][nextColumn] === "W";
        };
        var northEdge = !waterAt(column, row - 1);
        var eastEdge = !waterAt(column + 1, row);
        var southEdge = !waterAt(column, row + 1);
        var westEdge = !waterAt(column - 1, row);
        var waterGradient = context.createLinearGradient(0, 0, 0, Config.worldHeight);
        waterGradient.addColorStop(0, "#267f9c");
        waterGradient.addColorStop(0.55, "#176b8d");
        waterGradient.addColorStop(1, "#0f5679");

        // Fill every water cell edge-to-edge. Only the outside perimeter receives
        // a bank, so connected cells read as one continuous body of water.
        context.fillStyle = "#0c496b";
        context.fillRect(x, y, size, size);
        context.fillStyle = waterGradient;
        context.fillRect(x, y, size, size);
        context.fillStyle = "rgba(91, 185, 195, 0.08)";
        context.fillRect(x, y + 2, size, size - 4);

        context.strokeStyle = "rgba(139, 226, 226, 0.48)";
        context.lineWidth = 2;
        [19, 43].forEach(function (waveOffset, waveIndex) {
          var waveY = y + waveOffset;
          context.beginPath();
          for (var pointX = x; pointX <= x + size; pointX += 6) {
            var pointY = waveY + Math.sin((pointX + waveY * 0.35 + worldMap.seed * 0.07 + waveIndex * 31) * 0.105) * 3;
            if (pointX === x) { context.moveTo(pointX, pointY); } else { context.lineTo(pointX, pointY); }
          }
          context.stroke();
        });

        context.fillStyle = "rgba(150, 225, 217, 0.25)";
        if (hash2(column, row, worldMap.seed + 313) > 0.48) {
          context.fillRect(x + 17, y + 10, 11, 2);
          context.fillRect(x + 31, y + 10, 5, 2);
        }

        var drawHorizontalBank = function (top) {
          var edgeY = top ? y : y + size;
          var direction = top ? 1 : -1;
          context.fillStyle = "#3b352c";
          context.fillRect(x, edgeY - (top ? 0 : 7), size, 7);
          context.fillStyle = "#776044";
          context.fillRect(x, edgeY + direction * 2 - (top ? 0 : 6), size, 5);
          context.strokeStyle = "#ae9465";
          context.lineWidth = 2;
          context.beginPath();
          context.moveTo(x, edgeY + direction * 7);
          context.lineTo(x + 13, edgeY + direction * 9);
          context.lineTo(x + 27, edgeY + direction * 7);
          context.lineTo(x + 43, edgeY + direction * 10);
          context.lineTo(x + size, edgeY + direction * 7);
          context.stroke();
          context.strokeStyle = "rgba(132, 208, 194, 0.52)";
          context.lineWidth = 3;
          context.beginPath();
          context.moveTo(x, edgeY + direction * 12);
          context.lineTo(x + size, edgeY + direction * 12);
          context.stroke();
        };
        var drawVerticalBank = function (left) {
          var edgeX = left ? x : x + size;
          var direction = left ? 1 : -1;
          context.fillStyle = "#3b352c";
          context.fillRect(edgeX - (left ? 0 : 7), y, 7, size);
          context.fillStyle = "#776044";
          context.fillRect(edgeX + direction * 2 - (left ? 0 : 6), y, 5, size);
          context.strokeStyle = "#9f865d";
          context.lineWidth = 2;
          context.beginPath();
          context.moveTo(edgeX + direction * 7, y);
          context.lineTo(edgeX + direction * 9, y + 14);
          context.lineTo(edgeX + direction * 7, y + 30);
          context.lineTo(edgeX + direction * 10, y + 45);
          context.lineTo(edgeX + direction * 7, y + size);
          context.stroke();
          context.strokeStyle = "rgba(132, 208, 194, 0.46)";
          context.lineWidth = 3;
          context.beginPath();
          context.moveTo(edgeX + direction * 12, y);
          context.lineTo(edgeX + direction * 12, y + size);
          context.stroke();
        };

        if (northEdge) { drawHorizontalBank(true); }
        if (eastEdge) { drawVerticalBank(false); }
        if (southEdge) { drawHorizontalBank(false); }
        if (westEdge) { drawVerticalBank(true); }
      }
      context.restore();
    },

    drawSpawnMarkers: function (context, worldMap) {
      context.save();
      context.strokeStyle = "rgba(140, 246, 195, 0.42)";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(worldMap.playerSpawn.x, worldMap.playerSpawn.y, 31, 0, Math.PI * 2);
      context.stroke();
      context.fillStyle = "rgba(140, 246, 195, 0.12)";
      context.fill();
      context.restore();
    }
  };

  TankGame.Map = Map;
}());
