(function () {
  "use strict";

  window.TankGame = window.TankGame || {};
  window.TankGame.Collision = {
    clamp: function (value, minimum, maximum) {
      return Math.max(minimum, Math.min(maximum, value));
    },

    circleIntersectsRectangle: function (circle, rectangle) {
      var x = this.clamp(circle.x, rectangle.x, rectangle.x + rectangle.width);
      var y = this.clamp(circle.y, rectangle.y, rectangle.y + rectangle.height);
      var dx = circle.x - x;
      var dy = circle.y - y;
      return dx * dx + dy * dy <= circle.radius * circle.radius;
    },

    segmentIntersectsRectangle: function (x1, y1, x2, y2, rectangle, padding) {
      var minX = rectangle.x - padding;
      var minY = rectangle.y - padding;
      var maxX = rectangle.x + rectangle.width + padding;
      var maxY = rectangle.y + rectangle.height + padding;
      var dx = x2 - x1;
      var dy = y2 - y1;
      var t0 = 0;
      var t1 = 1;
      var edges = [[-dx, x1 - minX], [dx, maxX - x1], [-dy, y1 - minY], [dy, maxY - y1]];

      for (var i = 0; i < edges.length; i += 1) {
        var p = edges[i][0];
        var q = edges[i][1];
        if (p === 0 && q < 0) { return false; }
        if (p !== 0) {
          var ratio = q / p;
          if (p < 0) {
            if (ratio > t1) { return false; }
            if (ratio > t0) { t0 = ratio; }
          } else {
            if (ratio < t0) { return false; }
            if (ratio < t1) { t1 = ratio; }
          }
        }
      }
      return true;
    },

    segmentIntersectsCircle: function (x1, y1, x2, y2, circle, padding) {
      var dx = x2 - x1;
      var dy = y2 - y1;
      var lengthSquared = dx * dx + dy * dy;
      var t = lengthSquared === 0 ? 0 : ((circle.x - x1) * dx + (circle.y - y1) * dy) / lengthSquared;
      t = this.clamp(t, 0, 1);
      var closestX = x1 + dx * t;
      var closestY = y1 + dy * t;
      var distanceX = circle.x - closestX;
      var distanceY = circle.y - closestY;
      var radius = circle.radius + padding;
      return distanceX * distanceX + distanceY * distanceY <= radius * radius;
    },

    // 点到线段的最短距离平方（2D 地面平面）。
    pointSegmentDistanceSquared: function (px, py, x1, y1, x2, y2) {
      var dx = x2 - x1;
      var dy = y2 - y1;
      var lengthSquared = dx * dx + dy * dy;
      var t = lengthSquared === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lengthSquared;
      t = this.clamp(t, 0, 1);
      var cx = x1 + dx * t;
      var cy = y1 + dy * t;
      var ex = px - cx;
      var ey = py - cy;
      return ex * ex + ey * ey;
    },

    // 线段与线段的最近距离平方：相交为 0，否则取四个端点到对方线段的最小值。
    segmentSegmentDistanceSquared: function (ax, ay, bx, by, cx, cy, dx, dy) {
      var rx = bx - ax;
      var ry = by - ay;
      var sx = dx - cx;
      var sy = dy - cy;
      var denominator = rx * sy - ry * sx;
      if (Math.abs(denominator) > 1e-9) {
        var qx = cx - ax;
        var qy = cy - ay;
        var t = (qx * sy - qy * sx) / denominator;
        var u = (qx * ry - qy * rx) / denominator;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) { return 0; }
      }
      return Math.min(
        this.pointSegmentDistanceSquared(ax, ay, cx, cy, dx, dy),
        this.pointSegmentDistanceSquared(bx, by, cx, cy, dx, dy),
        this.pointSegmentDistanceSquared(cx, cy, ax, ay, bx, by),
        this.pointSegmentDistanceSquared(dx, dy, ax, ay, bx, by)
      );
    },

    // 子弹线段 vs 炮管胶囊（枢轴 → 炮口，半径 barrelRadius）。
    segmentIntersectsCapsule: function (x1, y1, x2, y2, ax, ay, bx, by, radius) {
      var limit = Math.max(0, radius);
      return this.segmentSegmentDistanceSquared(x1, y1, x2, y2, ax, ay, bx, by) <= limit * limit;
    },

    // 2.5D 受击体积：车体 / 炮台基座按地面足迹圆，炮台再补一根随 turretAngle 旋转的炮管胶囊。
    // 玩法仍全部在未投影的俯视平面计算；渲染再统一压扁，避免屏幕空间与逻辑空间两套口径。
    segmentIntersectsTank: function (x1, y1, x2, y2, tank, padding) {
      if (!tank) { return false; }
      var entities = window.TankGame && window.TankGame.Entities;
      var radius = (entities && entities.getHitRadius) ? entities.getHitRadius(tank) : (tank.hitRadius || tank.radius || 0);
      if (this.segmentIntersectsCircle(x1, y1, x2, y2, { x: tank.x, y: tank.y, radius: radius }, padding)) {
        return true;
      }
      if (!tank.isTurret) { return false; }
      var scale = tank.visualScale || 1;
      var muzzle = (entities && entities.getMuzzleDistance) ? entities.getMuzzleDistance(tank) : 62 * scale;
      var angle = tank.turretAngle || 0;
      var tipX = tank.x + Math.cos(angle) * muzzle;
      var tipY = tank.y + Math.sin(angle) * muzzle;
      var view = window.TankGame && window.TankGame.View;
      var barrelRadius = (view && view.isPitched && view.isPitched() ? 10 : 8) * scale;
      return this.segmentIntersectsCapsule(x1, y1, x2, y2, tank.x, tank.y, tipX, tipY, barrelRadius + Math.max(0, padding || 0));
    },

    tankCollidesWithWreck: function (tank, wrecks) {
      return (wrecks || []).some(function (wreck) {
        if (!wreck.wreck) { return false; }
        var dx = tank.x - wreck.x;
        var dy = tank.y - wreck.y;
        var minimumDistance = tank.radius + wreck.radius;
        return dx * dx + dy * dy < minimumDistance * minimumDistance;
      });
    }
  };
}());
