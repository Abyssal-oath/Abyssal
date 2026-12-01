/* Abyssal Oath — recognizable scroll-reactive background */
(function () {
	"use strict";

	var canvas = document.getElementById("abyss-canvas");
	if (!canvas) return;
	var ctx = canvas.getContext("2d", { alpha: true });
	if (!ctx) return;

	var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
	var dpr = Math.min(window.devicePixelRatio || 1, 2);
	var width = 0;
	var height = 0;
	var target = 0;
	var progress = 0;
	var raf = 0;
	var last = 0;
	var particles = [];
	var glyphs = "VOID/OATH/NULL/ABYSS/ENTROPY".split("/");

	function resize() {
		width = window.innerWidth;
		height = window.innerHeight;
		canvas.width = Math.floor(width * dpr);
		canvas.height = Math.floor(height * dpr);
		canvas.style.width = width + "px";
		canvas.style.height = height + "px";
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		particles = [];
		for (var i = 0; i < 140; i += 1) {
			particles.push({
				x: Math.random(),
				y: Math.random(),
				z: Math.random(),
				speed: 0.35 + Math.random() * 1.1,
				phase: Math.random() * 6.28
			});
		}
	}

	function scrollProgress() {
		var max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
		return Math.max(0, Math.min(1, scrollY / max));
	}

	function line(x1, y1, x2, y2, color, weight) {
		ctx.beginPath();
		ctx.moveTo(x1, y1);
		ctx.lineTo(x2, y2);
		ctx.strokeStyle = color;
		ctx.lineWidth = weight || 1;
		ctx.stroke();
	}

	function polygon(cx, cy, radius, sides, rotation, color, weight) {
		ctx.beginPath();
		for (var i = 0; i <= sides; i += 1) {
			var a = rotation + (Math.PI * 2 * i) / sides;
			var x = cx + Math.cos(a) * radius;
			var y = cy + Math.sin(a) * radius;
			if (i === 0) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		}
		ctx.strokeStyle = color;
		ctx.lineWidth = weight || 1;
		ctx.stroke();
	}

	function drawSigil(cx, cy, size, rotation, alpha) {
		ctx.save();
		ctx.translate(cx, cy);
		ctx.rotate(rotation);
		ctx.strokeStyle = "rgba(208, 0, 0, " + alpha + ")";
		ctx.lineWidth = Math.max(1, size * 0.008);
		ctx.beginPath();
		ctx.arc(0, 0, size, 0, Math.PI * 2);
		ctx.stroke();
		polygon(0, 0, size * 0.82, 5, -Math.PI / 2, "rgba(230, 224, 213, " + (alpha * 0.78) + ")", Math.max(1, size * 0.006));
		polygon(0, 0, size * 0.46, 5, Math.PI / 2, "rgba(208, 0, 0, " + (alpha * 0.85) + ")", Math.max(1, size * 0.005));
		ctx.fillStyle = "rgba(208, 0, 0, " + Math.min(0.9, alpha * 1.8) + ")";
		ctx.beginPath();
		ctx.arc(0, 0, Math.max(2, size * 0.06), 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}

	function drawThreshold(cx, cy, p, time) {
		var radius = Math.min(width, height) * (0.28 + p * 0.16);
		var breath = 1 + Math.sin(time * 0.0011) * 0.012;
		var rim = ctx.createRadialGradient(cx, cy, radius * 0.68, cx, cy, radius * 1.18);
		rim.addColorStop(0, "rgba(5, 5, 5, 0.98)");
		rim.addColorStop(0.72, "rgba(5, 5, 5, 0.98)");
		rim.addColorStop(0.86, "rgba(139, 0, 0, 0.22)");
		rim.addColorStop(0.94, "rgba(208, 0, 0, 0.48)");
		rim.addColorStop(1, "rgba(208, 0, 0, 0)");
		ctx.fillStyle = rim;
		ctx.beginPath();
		ctx.arc(cx, cy, radius * 1.2, 0, Math.PI * 2);
		ctx.fill();

		ctx.save();
		ctx.translate(cx, cy);
		ctx.scale(breath, breath);
		ctx.strokeStyle = "rgba(208, 0, 0, 0.48)";
		ctx.lineWidth = 1;
		ctx.setLineDash([48, 18]);
		ctx.beginPath();
		ctx.arc(0, 0, radius * 1.05, time * 0.00012, Math.PI * 1.72 + time * 0.00012);
		ctx.stroke();
		ctx.setLineDash([]);
		ctx.strokeStyle = "rgba(230, 224, 213, 0.18)";
		ctx.beginPath();
		ctx.arc(0, 0, radius * 0.92, -0.28, Math.PI + 0.28);
		ctx.stroke();
		ctx.restore();

		for (var beam = -4; beam <= 4; beam += 1) {
			var x = cx + beam * radius * 0.22;
			line(x, 0, x + beam * 8, cy - radius * 0.74, "rgba(139, 0, 0, 0.07)", 1);
		}

		/* Keep the mark recognizable, but subordinate to the hero copy. */
		drawSigil(cx, cy, radius * 0.42, -0.08 + time * 0.00004, 0.17);
	}

	function drawTunnel(cx, cy, p, time) {
		var travel = (p * 13 + time * 0.00012) % 1;
		for (var i = 0; i < 15; i += 1) {
			var z = (i / 15 + travel) % 1;
			var scale = 0.04 + z * 1.7;
			var w = width * 0.09 * scale;
			var h = height * 0.12 * scale;
			var a = 0.05 + z * 0.20;
			ctx.strokeStyle = "rgba(208, 0, 0, " + a + ")";
			ctx.lineWidth = i % 4 === 0 ? 2 : 1;
			ctx.strokeRect(cx - w, cy - h, w * 2, h * 2);
		}
		for (var ray = 0; ray < 20; ray += 1) {
			var angle = (Math.PI * 2 * ray) / 20 + p * 0.9;
			line(cx, cy, cx + Math.cos(angle) * width * 0.8, cy + Math.sin(angle) * height * 0.8, "rgba(139, 0, 0, 0.10)", 1);
		}
	}

	function drawZoomStreaks(cx, cy, amount, time) {
		var streakCount = 34;
		for (var i = 0; i < streakCount; i += 1) {
			var angle = (Math.PI * 2 * i) / streakCount + time * 0.00003;
			var inner = 40 + (i % 5) * 13;
			var outer = inner + amount * (width * 0.72 + (i % 4) * 80);
			var alpha = amount * (0.07 + (i % 3) * 0.025);
			line(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner,
				cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer,
				"rgba(208, 0, 0, " + alpha + ")", i % 6 === 0 ? 2 : 1);
		}
	}

	function drawArchiveRings(cx, cy, p, time) {
		for (var i = 0; i < 7; i += 1) {
			var r = 52 + i * 35 + Math.sin(time * 0.001 + i) * 4;
			ctx.beginPath();
			ctx.arc(cx, cy, r, 0, Math.PI * 2);
			ctx.strokeStyle = i % 2 ? "rgba(230, 224, 213, 0.17)" : "rgba(208, 0, 0, 0.35)";
			ctx.lineWidth = i === 0 ? 2 : 1;
			ctx.setLineDash(i % 2 ? [3, 11] : [28, 7]);
			ctx.stroke();
		}
		ctx.setLineDash([]);
		drawSigil(cx, cy, 48 + p * 35, time * 0.0002, 0.54);
	}

	function drawConstellation(cx, cy, p, time) {
		var nodes = [];
		for (var i = 0; i < 15; i += 1) {
			var a = i * 2.399 + time * 0.00008;
			var r = 60 + ((i * 43) % 210);
			nodes.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r * 0.62 });
		}
		for (var n = 0; n < nodes.length; n += 1) {
			for (var m = n + 1; m < nodes.length; m += 1) {
				var dx = nodes[n].x - nodes[m].x;
				var dy = nodes[n].y - nodes[m].y;
				if (dx * dx + dy * dy < 15000) line(nodes[n].x, nodes[n].y, nodes[m].x, nodes[m].y, "rgba(208, 0, 0, 0.24)", 1);
			}
		}
		nodes.forEach(function (node, i) {
			ctx.fillStyle = i % 3 === 0 ? "rgba(230, 224, 213, 0.86)" : "rgba(208, 0, 0, 0.75)";
			ctx.beginPath();
			ctx.arc(node.x, node.y, i % 3 === 0 ? 3 : 2, 0, Math.PI * 2);
			ctx.fill();
		});
		drawSigil(cx, cy, 250, -p * 1.4, 0.13);
	}

	function drawTerminal(cx, cy, p, time) {
		var w = Math.min(width * 0.64, 760);
		var h = Math.min(height * 0.54, 400);
		ctx.fillStyle = "rgba(2, 2, 2, 0.76)";
		ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
		ctx.strokeStyle = "rgba(208, 0, 0, 0.62)";
		ctx.lineWidth = 2;
		ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
		ctx.font = "13px JetBrains Mono, monospace";
		ctx.fillStyle = "rgba(230, 224, 213, 0.74)";
		for (var i = 0; i < 10; i += 1) {
			var text = ["abyssal oath terminal // v0.1", "> listening for a word", "> void", "> oath", "> null", "> entropy", "> the seal is listening…", "", "[ access denied ]", "_" ][i];
			ctx.fillText(text, cx - w / 2 + 28, cy - h / 2 + 35 + i * 28);
		}
		ctx.fillStyle = "rgba(208, 0, 0, 0.8)";
		ctx.fillRect(cx - w / 2 + 28, cy + h / 2 - 34, 8 + Math.floor((Math.sin(time * 0.006) + 1) * 3), 2);
	}

	function drawParticles(p, time) {
		particles.forEach(function (particle) {
			var z = (particle.z + p * particle.speed * 2.2 + time * 0.00003 * particle.speed) % 1;
			var scale = 0.25 + z * 1.8;
			var x = (particle.x - 0.5) * width * scale + width / 2;
			var y = (particle.y - 0.5) * height * scale + height / 2;
			if (x < -20 || x > width + 20 || y < -20 || y > height + 20) return;
			ctx.fillStyle = "rgba(230, 224, 213, " + (0.10 + z * 0.42) + ")";
			ctx.beginPath();
			ctx.arc(x, y, 0.6 + z * 2.2, 0, Math.PI * 2);
			ctx.fill();
		});
	}

	function draw(p, time) {
		var cx = width / 2;
		var cy = height * 0.48;
		ctx.clearRect(0, 0, width, height);
		ctx.fillStyle = "rgba(5, 5, 5, 0.96)";
		ctx.fillRect(0, 0, width, height);

		var glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(width, height) * 0.8);
		glow.addColorStop(0, "rgba(104, 0, 0, " + (0.18 + p * 0.10) + ")");
		glow.addColorStop(0.45, "rgba(38, 0, 0, 0.10)");
		glow.addColorStop(1, "rgba(0, 0, 0, 0)");
		ctx.fillStyle = glow;
		ctx.fillRect(0, 0, width, height);

		if (p < 0.22) {
			var zoom = Math.max(0, Math.min(1, p / 0.22));
			var easedZoom = zoom * zoom * (3 - 2 * zoom);
			ctx.save();
			ctx.translate(cx, cy);
			ctx.scale(1 + easedZoom * 2.75, 1 + easedZoom * 2.75);
			ctx.translate(-cx, -cy);
			drawThreshold(cx, cy, p, time);
			ctx.restore();
			drawZoomStreaks(cx, cy, easedZoom, time);
		}
		if (p >= 0.14 && p < 0.48) drawTunnel(cx, cy, p, time);
		if (p >= 0.30 && p < 0.68) drawArchiveRings(cx, cy, p, time);
		if (p >= 0.48 && p < 0.84) drawConstellation(cx, cy, p, time);
		if (p >= 0.68) drawTerminal(cx, cy, p, time);
		drawParticles(p, time);
	}

	function tick(time) {
		raf = 0;
		var delta = Math.min(50, time - last || 16);
		last = time;
		progress += (target - progress) * Math.min(1, delta * 0.010);
		document.documentElement.style.setProperty("--scroll-progress", progress.toFixed(4));
		draw(progress, reduceMotion.matches ? 0 : time);
		if (!reduceMotion.matches || Math.abs(target - progress) > 0.001) raf = requestAnimationFrame(tick);
	}

	function onScroll() {
		target = scrollProgress();
		if (!raf) raf = requestAnimationFrame(tick);
	}

	resize();
	target = scrollProgress();
	window.addEventListener("resize", resize, { passive: true });
	window.addEventListener("scroll", onScroll, { passive: true });
	draw(target, 0);
	raf = requestAnimationFrame(tick);
}());
