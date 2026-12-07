/**
 * Oliabak shape library.
 *
 * Added 2026-09-04 by Hossein Oliabak as part of Diagrams.
 * Licensed under the Apache License 2.0.
 *
 * Original work for this fork; not derived from an upstream draw.io file.
 * Shapes live under the mxgraph.oliabak.* namespace, which upstream does not
 * use, so a rebase can never collide with it.
 *
 * Contents:
 *   mxgraph.oliabak.arc        curved connector, one bow handle (symmetric)
 *   mxgraph.oliabak.scurve     curved connector, two independent bow handles
 *                              and a position handle on each hump
 *   mxgraph.oliabak.doubleLine two parallel lines on one edge, each with its
 *                              own arrowheads at either end
 *   mxgraph.oliabak.tunnel     see-through tube on a bowed centre line,
 *                              straight at zero curvature
 *   mxgraph.oliabak.arcArrow   block arrow bent along an ellipse, with tail,
 *                              head, band and head-size handles
 *   mxgraph.oliabak.ribbonArrow folded ribbon with a shaded underside
 *   mxgraph.oliabak.cornerRect rectangle whose four corners are set one at a
 *                              time: square, rounded, snipped or scooped;
 *                              each edge's line can be switched off
 *
 * The file also gives draw.io's own Rectangle, Parallelogram, Trapezoid,
 * Diamond, Hexagon and Triangle the same per-edge line switch; see the
 * Edge lines on stock shapes section.
 *
 * Every shape here carries fixed connection points. The drawn ones are read
 * from the same geometry the painter walks, so they follow the handles; see
 * the Connection points section below for the shared helpers.
 */
(function()
{
	// Percentage of the chord length used as the default bow.
	var DEFAULT_BOW = 30;

	// Where the S-curve's two control points sit along the chord, as a
	// percentage. The arc keeps the thirds a plain cubic uses.
	var DEFAULT_BOW_POS = 33.3;
	var DEFAULT_BOW_POS2 = 66.7;

	// A control point's fraction along the chord, read from the style and
	// kept off the ends, where a control point stops shaping anything.
	function bowFraction(style, key, def)
	{
		return Math.max(0.05, Math.min(0.95,
			parseFloat(mxUtils.getValue(style, key, def)) / 100));
	};

	// Depth of the open end as a fraction of its radius. Low enough to read
	// as a tube seen at an angle rather than a disc seen head on.
	var OPENING_DEPTH = 0.42;

	// Cubic control-handle length for a circular arc of angle a (radians).
	// The 4/3 tan(a/4) form is exact at the endpoints and within 0.02% of the
	// true circle for the 90-degree segments this file emits.
	function arcHandle(a)
	{
		return 4 / 3 * Math.tan(a / 4);
	};

	/**
	 * Emits a circular arc about the origin as cubic segments, from angle a0
	 * to a1 in radians, as [[c1x, c1y, c2x, c2y, x, y], ...]. Segments are
	 * capped at a quarter turn, where the cubic approximation of a circle is
	 * still visually exact, and the sweep may run either way.
	 */
	function arcCurves(r, a0, a1)
	{
		var sweep = a1 - a0;
		var steps = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)));
		var step = sweep / steps;
		var k = arcHandle(step) * r;
		var out = [];

		for (var i = 0; i < steps; i++)
		{
			var s = a0 + step * i;
			var e = s + step;
			var sx = Math.cos(s) * r, sy = Math.sin(s) * r;
			var ex = Math.cos(e) * r, ey = Math.sin(e) * r;

			// The tangent is the radius turned a quarter turn, signed by the
			// direction of the sweep.
			out.push([sx - Math.sin(s) * k, sy + Math.cos(s) * k,
				ex + Math.sin(e) * k, ey - Math.cos(e) * k, ex, ey]);
		}

		return out;
	};

	/**
	 * Mixes a hex colour towards white (amount > 0) or black (amount < 0).
	 * Returns the input unchanged if it is not a plain #rgb or #rrggbb value,
	 * so named colours and 'none' pass through instead of turning into NaN.
	 */
	function shade(color, amount)
	{
		if (typeof color !== 'string')
		{
			return color;
		}

		var hex = color.charAt(0) == '#' ? color.substring(1) : null;

		if (hex != null && hex.length == 3)
		{
			hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) +
				hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
		}

		if (hex == null || hex.length != 6 || !/^[0-9a-fA-F]{6}$/.test(hex))
		{
			return color;
		}

		var target = amount > 0 ? 255 : 0;
		var t = Math.abs(amount);
		var out = '#';

		for (var i = 0; i < 3; i++)
		{
			var v = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
			v = Math.round(v + (target - v) * t);
			out += ('0' + Math.max(0, Math.min(255, v)).toString(16)).slice(-2);
		}

		return out;
	};

	// ---------------------------------------------------------------------
	// Connection points
	// ---------------------------------------------------------------------

	/**
	 * A fixed connection point at (px, py), given as a fraction of the cell.
	 *
	 * perimeter is off on every point in this file. A perimeter point is a
	 * direction to project from the middle of the cell, which is right for a
	 * rectangle, where the projection lands back where it started, and wrong
	 * for everything else here: on a cylinder, an isometric box or a bent
	 * band, projecting moves the point off the drawing and onto the cell's
	 * box, which is exactly what these shapes are drawn to avoid.
	 */
	function cp(px, py)
	{
		return new mxConnectionConstraint(new mxPoint(px, py), false);
	};

	/**
	 * The sixteen points a rectangle has: the four corners, the four edge
	 * midpoints and the quarters between them. Used by the shapes whose
	 * outline is the cell itself, and as the fallback for a shape whose
	 * parameters have collapsed it into a plain box.
	 */
	function boxConstraints()
	{
		var out = [];
		var i;

		for (i = 0; i <= 4; i++)
		{
			out.push(cp(i / 4, 0));
			out.push(cp(i / 4, 1));
		}

		for (i = 1; i <= 3; i++)
		{
			out.push(cp(0, i / 4));
			out.push(cp(1, i / 4));
		}

		return out;
	};

	/**
	 * Points along the outline of a closed polygon given in cell pixels: each
	 * corner, and the midpoint of each side. Cheap way to give a drawn
	 * outline useful points without naming them one at a time.
	 */
	function outlineConstraints(pts, w, h)
	{
		var out = [];

		for (var i = 0; i < pts.length; i++)
		{
			var a = pts[i];
			var b = pts[(i + 1) % pts.length];
			out.push(cp(a[0] / w, a[1] / h));
			out.push(cp((a[0] + b[0]) / 2 / w, (a[1] + b[1]) / 2 / h));
		}

		return out;
	};

	// ---------------------------------------------------------------------
	// Curved connectors
	// ---------------------------------------------------------------------

	/**
	 * A connector drawn as a single cubic Bezier. The two control points sit
	 * at one third and two thirds along the chord, pushed sideways by 'bow'
	 * and 'bow2' percent of the chord length. Because both offsets are
	 * relative to the chord, the curve keeps its shape when either endpoint
	 * moves or the diagram is zoomed.
	 *
	 * With more than two points the edge has waypoints, and bowing individual
	 * segments would fight the route the user just drew. In that case this
	 * falls back to the stock smooth-polyline rendering.
	 */
	function mxShapeOliabakArc()
	{
		mxConnector.call(this);
	};

	mxUtils.extend(mxShapeOliabakArc, mxConnector);

	// Positive 'bow' and 'bow2' both push the same way, so the default is a
	// symmetric arc. The handle writes both keys together.
	mxShapeOliabakArc.prototype.symmetric = true;

	mxShapeOliabakArc.prototype.customProperties = [
		{name: 'bow', dispName: 'Curvature', type: 'float', min: -400, max: 400,
			defVal: DEFAULT_BOW}
	];

	/**
	 * Returns [p0, c1, c2, p3] in absolute coordinates, or null when the edge
	 * has waypoints or zero length.
	 */
	mxShapeOliabakArc.prototype.getBowPoints = function(pts)
	{
		if (pts == null || pts.length != 2 || pts[0] == null || pts[1] == null)
		{
			return null;
		}

		var p0 = pts[0];
		var p3 = pts[1];
		var dx = p3.x - p0.x;
		var dy = p3.y - p0.y;
		var len = Math.sqrt(dx * dx + dy * dy);

		if (len < 1)
		{
			return null;
		}

		var ux = dx / len;
		var uy = dy / len;
		// Left-hand normal, so a positive bow always bulges the same side
		// regardless of which way the edge was drawn.
		var nx = -uy;
		var ny = ux;

		var b1 = mxUtils.getValue(this.style, 'bow', DEFAULT_BOW) / 100 * len;
		var b2 = this.symmetric ? b1 :
			mxUtils.getValue(this.style, 'bow2', -DEFAULT_BOW) / 100 * len;
		// The arc is symmetric by construction, so its control points stay
		// at the thirds. The S-curve's slide along the chord.
		var t1 = this.symmetric ? 1 / 3 :
			bowFraction(this.style, 'bowPos', DEFAULT_BOW_POS);
		var t2 = this.symmetric ? 2 / 3 :
			bowFraction(this.style, 'bowPos2', DEFAULT_BOW_POS2);

		return [p0,
			new mxPoint(p0.x + ux * len * t1 + nx * b1,
				p0.y + uy * len * t1 + ny * b1),
			new mxPoint(p0.x + ux * len * t2 + nx * b2,
				p0.y + uy * len * t2 + ny * b2),
			p3];
	};

	/**
	 * Runs the marker plumbing around a caller-supplied paint step.
	 *
	 * createMarker reads pts[0]/pts[1] for the start and pts[n-1]/pts[n-2] for
	 * the end to get the direction, and shortens the outer point so the line
	 * does not poke out through the arrowhead. It must therefore run before
	 * the line is painted, while the markers themselves are drawn after, with
	 * shadow and dash turned off so an arrowhead stays solid on a dashed line.
	 */
	mxShapeOliabakArc.prototype.paintWithMarkers = function(c, pts, paint)
	{
		var sourceMarker = this.createMarker(c, pts, true);
		var targetMarker = this.createMarker(c, pts, false);

		paint.call(this);

		c.setShadow(false);
		c.setDashed(false);

		if (sourceMarker != null)
		{
			c.setFillColor(mxUtils.getValue(this.style,
				mxConstants.STYLE_STARTFILLCOLOR, this.stroke));
			sourceMarker();
		}

		if (targetMarker != null)
		{
			c.setFillColor(mxUtils.getValue(this.style,
				mxConstants.STYLE_ENDFILLCOLOR, this.stroke));
			targetMarker();
		}
	};

	mxShapeOliabakArc.prototype.paintEdgeShape = function(c, pts)
	{
		var bp = this.getBowPoints(pts);

		if (bp == null)
		{
			// Waypoints present, or the edge is too short to have a direction.
			// Bowing each segment would fight the route the user just drew, so
			// run a spline through the points instead. Painting it curved
			// rather than deferring to mxPolyline is deliberate: a shape called
			// Curved Line should not straighten into corners just because the
			// stock curved style is off.
			this.paintWithMarkers(c, pts, function()
			{
				if (pts.length > 2)
				{
					this.paintCurvedLine(c, pts);
				}
				else
				{
					this.paintLine(c, pts, this.isRounded);
				}
			});

			return;
		}

		// Handing the markers the control points instead of the far endpoint
		// makes both arrowheads follow the curve's tangent, not the chord.
		var markerPts = [bp[0], bp[1], bp[2], bp[3]];

		this.paintWithMarkers(c, markerPts, function()
		{
			c.begin();
			c.moveTo(markerPts[0].x, markerPts[0].y);
			c.curveTo(bp[1].x, bp[1].y, bp[2].x, bp[2].y,
				markerPts[3].x, markerPts[3].y);
			c.stroke();
		});
	};

	// The curve leaves the chord's bounding box, so measure the painted
	// geometry instead. Without this the selection outline, hit area and
	// export crop all clip the bulge.
	mxShapeOliabakArc.prototype.updateBoundingBox = function()
	{
		this.useSvgBoundingBox = true;
		mxShape.prototype.updateBoundingBox.apply(this, arguments);
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.arc', mxShapeOliabakArc);

	/**
	 * Same curve, but the two bows move independently, which is what makes an
	 * S, a hook or a lazy sweep possible, and each control point can slide
	 * along the chord ('bowPos', 'bowPos2', percent), which is what lets one
	 * hump be long and lazy and the other short and sharp.
	 */
	function mxShapeOliabakSCurve()
	{
		mxShapeOliabakArc.call(this);
	};

	mxUtils.extend(mxShapeOliabakSCurve, mxShapeOliabakArc);

	mxShapeOliabakSCurve.prototype.symmetric = false;

	mxShapeOliabakSCurve.prototype.customProperties = [
		{name: 'bow', dispName: 'Start Curvature', type: 'float', min: -400,
			max: 400, defVal: DEFAULT_BOW},
		{name: 'bow2', dispName: 'End Curvature', type: 'float', min: -400,
			max: 400, defVal: -DEFAULT_BOW},
		{name: 'bowPos', dispName: 'Start Position', type: 'float', min: 5,
			max: 95, defVal: DEFAULT_BOW_POS},
		{name: 'bowPos2', dispName: 'End Position', type: 'float', min: 5,
			max: 95, defVal: DEFAULT_BOW_POS2}
	];

	mxCellRenderer.registerShape('mxgraph.oliabak.scurve', mxShapeOliabakSCurve);

	// ---------------------------------------------------------------------
	// Double line
	// ---------------------------------------------------------------------

	// How far apart the two lines run, centre to centre, in pixels.
	var DEFAULT_LINE_GAP = 6;

	// Beyond this multiple of the gap a mitred corner is cut off square. An
	// unbounded miter shoots off to infinity as a corner closes up, and on a
	// double line that shows as a spike where the two lines should simply
	// turn.
	var MITER_LIMIT = 4;

	/**
	 * A polyline running parallel to the given one at distance d, positive
	 * being the left-hand side looking from the first point to the last.
	 *
	 * Each corner is mitred: the offset point is where the two offset
	 * segments meet, so the two lines stay the same distance apart the whole
	 * way round a bend. Offsetting each segment on its own instead leaves a
	 * notch on the inside of every corner and a gap on the outside.
	 *
	 * The identity used is that for unit normals n1 and n2 of the segments
	 * either side of a corner, the miter offset is (n1 + n2) * d / (1 + n1.n2),
	 * since |n1 + n2| = 2cos(t) and the miter runs d / cos(t) along it, where
	 * 2t is the turn. The denominator goes to zero only where the line doubles
	 * back on itself, which the miter cap covers.
	 */
	function offsetPolyline(pts, d)
	{
		// A missing point has no position and a repeated one no direction to
		// offset along, and routing can leave either on a corner. Both go
		// before anything is measured.
		var clean = [];
		var i;

		for (i = 0; i < pts.length; i++)
		{
			var q = clean[clean.length - 1];

			if (pts[i] != null && (q == null || Math.abs(pts[i].x - q.x) > 1e-6 ||
				Math.abs(pts[i].y - q.y) > 1e-6))
			{
				clean.push(pts[i]);
			}
		}

		if (clean.length < 2)
		{
			return null;
		}

		// Left-hand unit normal of each segment. With y running down the
		// screen, turning the direction this way puts a positive offset above
		// a left-to-right line, which is the one a reader calls the first.
		var norms = [];

		for (i = 1; i < clean.length; i++)
		{
			var dx = clean[i].x - clean[i - 1].x;
			var dy = clean[i].y - clean[i - 1].y;
			var len = Math.sqrt(dx * dx + dy * dy);
			norms.push([dy / len, -dx / len]);
		}

		var out = [];
		var cap = Math.abs(d) * MITER_LIMIT;

		for (i = 0; i < clean.length; i++)
		{
			var a = norms[Math.max(0, i - 1)];
			var b = norms[Math.min(norms.length - 1, i)];
			var k = 1 + a[0] * b[0] + a[1] * b[1];
			var ox, oy;

			if (k > 1e-6)
			{
				ox = (a[0] + b[0]) * d / k;
				oy = (a[1] + b[1]) * d / k;
				var len2 = Math.sqrt(ox * ox + oy * oy);

				if (len2 > cap)
				{
					ox = ox / len2 * cap;
					oy = oy / len2 * cap;
				}
			}
			else
			{
				// The line doubles back here; there is no miter to take, so
				// the corner is squared off on the outgoing segment's normal.
				ox = b[0] * d;
				oy = b[1] * d;
			}

			out.push(new mxPoint(clean[i].x + ox, clean[i].y + oy));
		}

		return out;
	};

	/**
	 * Two parallel lines on one edge, each carrying its own arrowheads.
	 *
	 * draw.io's own double line is the Double connection, shape 'link': an
	 * open-ended block arrow whose two visible lines are the two sides of a
	 * single filled band. That is why its Line start and Line end controls
	 * are greyed out. A band has one outline, and an arrowhead belongs to a
	 * line, so there is nowhere for two of them to go, let alone four.
	 *
	 * This draws two real lines instead, offset from the edge's own route by
	 * half of 'lineGap' each way, and gives each of them the full marker
	 * plumbing. The first line reads the stock marker keys, so the Format
	 * panel's own Line start and Line end controls drive it and a diagram
	 * that is switched to this shape keeps the arrowheads it already had; the
	 * second line reads the same keys with a 2 on the end. Both heads the same
	 * way is a wide one-way link, opposite ways is a duplex pair, and a head
	 * at each end of each line is a two-way link drawn twice over.
	 */
	function mxShapeOliabakDoubleLine()
	{
		mxConnector.call(this);
	};

	mxUtils.extend(mxShapeOliabakDoubleLine, mxConnector);

	// 'lineGap' has a Gap row of its own in Format > Style, next to the two
	// lines' arrowheads, so it is deliberately not also declared as a custom
	// property: that would list it a second time under Property, two controls
	// for one value.
	mxShapeOliabakDoubleLine.prototype.getLineGap = function()
	{
		var gap = parseFloat(mxUtils.getValue(this.style, 'lineGap',
			DEFAULT_LINE_GAP));

		return isNaN(gap) ? DEFAULT_LINE_GAP : Math.max(0, Math.min(200, gap));
	};

	/**
	 * mxConnector's marker plumbing with the style keys named rather than
	 * fixed, so the second line can carry arrowheads of its own.
	 *
	 * Like the original it shortens the end point in place, so that the line
	 * does not poke out through the arrowhead; that is why every marker is
	 * prepared before either line is painted and drawn afterwards.
	 */
	mxShapeOliabakDoubleLine.prototype.createLineMarker = function(c, pts, source,
		second)
	{
		var suffix = second ? '2' : '';
		var n = pts.length;
		var type = mxUtils.getValue(this.style,
			(source ? mxConstants.STYLE_STARTARROW : mxConstants.STYLE_ENDARROW) + suffix);
		var p0 = source ? pts[1] : pts[n - 2];
		var pe = source ? pts[0] : pts[n - 1];

		if (type == null || type == mxConstants.NONE || p0 == null || pe == null)
		{
			return null;
		}

		var dx = pe.x - p0.x;
		var dy = pe.y - p0.y;
		var dist = Math.sqrt(dx * dx + dy * dy);

		if (!(dist > 0))
		{
			return null;
		}

		var size = parseFloat(mxUtils.getValue(this.style,
			(source ? mxConstants.STYLE_STARTSIZE : mxConstants.STYLE_ENDSIZE) + suffix,
			mxConstants.DEFAULT_MARKERSIZE));
		var filled = mxUtils.getValue(this.style,
			(source ? mxConstants.STYLE_STARTFILL : mxConstants.STYLE_ENDFILL) + suffix,
			'1') != '0';

		return mxMarker.createMarker(c, this, type, pe, dx / dist, dy / dist,
			isNaN(size) ? mxConstants.DEFAULT_MARKERSIZE : size, source,
			this.strokewidth, filled);
	};

	mxShapeOliabakDoubleLine.prototype.paintEdgeShape = function(c, pts)
	{
		// A curve becomes a fine polyline first, so the offset is the same
		// straight-segment walk either way and the two lines cannot part
		// company on a bend. This is what mxArrowConnector does for its band.
		var curved = this.style != null && pts.length > 2 &&
			(this.style[mxConstants.STYLE_CURVED] == 1 ||
			this.style[mxConstants.STYLE_BEZIER] == 1) &&
			typeof Graph !== 'undefined' && Graph.getCurvePoints != null;
		var base = curved ?
			Graph.getCurvePoints(pts, this.style[mxConstants.STYLE_BEZIER] == 1) : pts;
		var gap = this.getLineGap();
		var lines = [offsetPolyline(base, gap / 2), offsetPolyline(base, -gap / 2)];
		var i, k;

		if (lines[0] == null || lines[1] == null)
		{
			return;
		}

		// Prepared before anything is painted: see createLineMarker.
		var markers = [
			[this.createLineMarker(c, lines[0], true, false),
				this.createLineMarker(c, lines[0], false, false)],
			[this.createLineMarker(c, lines[1], true, true),
				this.createLineMarker(c, lines[1], false, true)]];

		for (i = 0; i < 2; i++)
		{
			// mxPolyline's painter, not mxConnector's: the fork's line-jump
			// override reroutes from the edge's own centre line, which is not
			// where either of these two lines runs, and would draw that centre
			// line twice over. A double line therefore takes no line jumps.
			mxPolyline.prototype.paintLine.call(this, c, lines[i],
				this.isRounded && !curved);
		}

		// An arrowhead stays solid on a dashed line and casts no shadow of
		// its own.
		c.setShadow(false);
		c.setDashed(false);

		for (i = 0; i < 2; i++)
		{
			for (k = 0; k < 2; k++)
			{
				if (markers[i][k] != null)
				{
					c.setFillColor(mxUtils.getValue(this.style, (k == 0) ?
						mxConstants.STYLE_STARTFILLCOLOR :
						mxConstants.STYLE_ENDFILLCOLOR, this.stroke));
					markers[i][k]();
				}
			}
		}
	};

	/**
	 * Both lines and every arrowhead lie outside the route the edge was
	 * measured from, so the box has to be grown by half the gap and by the
	 * largest of the four markers, or the selection outline, the hit area and
	 * an export crop all clip them.
	 */
	mxShapeOliabakDoubleLine.prototype.augmentBoundingBox = function(bbox)
	{
		mxShape.prototype.augmentBoundingBox.apply(this, arguments);

		var arrows = [mxConstants.STYLE_STARTARROW, mxConstants.STYLE_ENDARROW,
			mxConstants.STYLE_STARTARROW + '2', mxConstants.STYLE_ENDARROW + '2'];
		var sizes = [mxConstants.STYLE_STARTSIZE, mxConstants.STYLE_ENDSIZE,
			mxConstants.STYLE_STARTSIZE + '2', mxConstants.STYLE_ENDSIZE + '2'];
		var size = 0;

		for (var i = 0; i < arrows.length; i++)
		{
			if (mxUtils.getValue(this.style, arrows[i], mxConstants.NONE) !=
				mxConstants.NONE)
			{
				size = Math.max(size, mxUtils.getNumber(this.style, sizes[i],
					mxConstants.DEFAULT_MARKERSIZE) + 1);
			}
		}

		bbox.grow((size + this.getLineGap() / 2) * this.scale);
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.doubleLine',
		mxShapeOliabakDoubleLine);

	// ---------------------------------------------------------------------
	// Tunnel
	// ---------------------------------------------------------------------

	/**
	 * A tube swept along a bowed centre line, for drawing a VPN tunnel over a
	 * topology.
	 *
	 * The centre line is a cubic Bezier between the midpoints of two opposite
	 * edges, pushed sideways by 'tunnelBow'. Zero is a straight run, so one
	 * shape and one handle cover both a plain site to site tunnel and one that
	 * has to bend around whatever sits under it. The bow is a percentage of
	 * the clearance left between the tube and the cell edge, so the tunnel can
	 * bow to its limit without ever leaving its own bounds.
	 *
	 * Both ends are holes in the fill. What shows through them is a second,
	 * locked cell, mxgraph.oliabak.tunnelMouths, that fills just the two
	 * openings and follows this one (see the tunnel sync below). The two
	 * cells are what give the tunnel its layers: whatever is sent behind the
	 * mouths is hidden by them, whatever sits between the mouths and the
	 * tunnel shows in the openings and is hidden by the wall, and whatever is
	 * above the tunnel is simply on top. One shape could not do that, since
	 * everything a shape draws sits at a single depth. The openings are the
	 * page colour by default, so they still look like openings; each end can
	 * be coloured on its own (Interior, Interior (Far End) under Fill).
	 *
	 * The round tube shading is one gradient rather than separate highlight
	 * bands, so a half-transparent fill still lands exactly once.
	 */
	function mxShapeOliabakTunnel(bounds, fill, stroke, strokewidth)
	{
		mxShape.call(this);
		this.bounds = bounds;
		this.fill = fill;
		this.stroke = stroke;
		this.strokewidth = (strokewidth != null) ? strokewidth : 1;
	};

	mxUtils.extend(mxShapeOliabakTunnel, mxShape);

	mxShapeOliabakTunnel.prototype.customProperties = [
		{name: 'tunnelBow', dispName: 'Curvature', type: 'float', min: -100,
			max: 100, defVal: 0},
		{name: 'tunnelWidth', dispName: 'Width', type: 'float', min: 0.05,
			max: 0.9, defVal: 0.45},
		// Flat by default. The round-tube gradient reads as decoration on a
		// diagram whose other shapes are solid, and it fights a fill the user
		// has chosen deliberately. Raise it where the tube wants to look round.
		{name: 'tunnelShading', dispName: 'Shading', type: 'float', min: 0,
			max: 1, defVal: 0},
		{name: 'tunnelEndDepth', dispName: 'End Face', type: 'float', min: 0.05,
			max: 1, defVal: 0.38},
		{name: 'tunnelEnds', dispName: 'Open Ends', type: 'bool', defVal: true},
		// What fills the openings. Primary, so both sit in Format > Style
		// under Fill next to the fill itself rather than down in Property.
		// 'default' is the page colour, so a mouth reads as an opening onto
		// the page while still hiding whatever is sent behind it; 'none' is a
		// true hole. The far end follows the near one unless set on its own.
		// undefinedColor tells the row that an unset key means 'default', so
		// its checkbox shows ticked and its swatch the page colour, which is
		// what is drawn; without it the row would read as no colour at all.
		{name: 'tunnelInteriorColor', dispName: 'Interior', type: 'color',
			defVal: 'default', primary: true, undefinedColor: 'default',
			get defaultColor() { return tunnelPageColor(); }},
		{name: 'tunnelInteriorColor2', dispName: 'Interior (Far End)', type: 'color',
			defVal: 'default', primary: true, undefinedColor: 'default',
			get defaultColor() { return tunnelPageColor(); }}
	];

	// The colour 'default' resolves to on the page, for the swatches above.
	function tunnelPageColor()
	{
		return (typeof Graph !== 'undefined' && Graph.prototype.shapeBackgroundColor != null) ?
			Graph.prototype.shapeBackgroundColor : '#ffffff';
	};

	// Outline samples along each side. Fixed rather than adaptive because the
	// centre line is a single gentle curve, where 64 segments stay under a
	// pixel of chord error at any size this shape is drawn at.
	var TUNNEL_STEPS = 64;

	// Depth of an end opening as a fraction of the tube radius. The same
	// foreshortening a cylinder uses, so a tunnel sits next to one without
	// looking like it is seen from a different angle.

	/**
	 * Resolves the styled geometry once, so the outline, the end openings,
	 * the handles and the connection points cannot drift apart.
	 */
	mxShapeOliabakTunnel.prototype.getTunnelGeometry = function(style, x, y, w, h)
	{
		var tw = Math.max(0.05, Math.min(0.9,
			mxUtils.getValue(style, 'tunnelWidth', 0.45)));
		var bow = Math.max(-100, Math.min(100,
			mxUtils.getValue(style, 'tunnelBow', 0)));

		var thick = tw * h;
		var cy = y + h / 2;
		// The openings bulge along the tube axis by half the thickness times
		// the end depth, so the centre line starts that far in and the mouths
		// land on the cell edge instead of hanging outside it. Without this a
		// deep end face would sit outside its own selection box.
		var endD = (mxUtils.getValue(style, 'tunnelEnds', '1') != '0') ?
			Math.max(0.05, Math.min(1, mxUtils.getValue(style, 'tunnelEndDepth', 0.38))) : 0;
		var inset = Math.min(w * 0.4, thick / 2 * endD);
		// What is left over once the tube itself is accounted for. Bowing by
		// the full 100 percent puts the tube's edge exactly on the cell edge.
		var clearance = (h - thick) / 2;
		var apex = bow / 100 * clearance;

		// For a cubic whose ends sit on the axis and whose control points are
		// both displaced by d, the midpoint lands at 0.75 * d. Scaling d by
		// 4/3 therefore makes 'apex' the true peak displacement rather than an
		// approximation of it.
		var d = 4 / 3 * apex;

		var x0 = x + inset, x1 = x + w - inset, span = x1 - x0;

		return {
			thick: thick, apex: apex, clearance: clearance, cy: cy,
			endDepth: endD,
			// Negative displacement, so a positive bow arches upwards.
			p0x: x0, p0y: cy,
			c1x: x0 + span / 3, c1y: cy - d,
			c2x: x0 + span * 2 / 3, c2y: cy - d,
			p3x: x1, p3y: cy
		};
	};

	function cubic(a, b, c, d, t)
	{
		var m = 1 - t;

		return m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d;
	};

	function cubicDeriv(a, b, c, d, t)
	{
		var m = 1 - t;

		return 3 * m * m * (b - a) + 6 * m * t * (c - b) + 3 * t * t * (d - c);
	};

	/**
	 * Centre line point and unit normal at t. The normal is what the tube is
	 * offset along, so the walls stay the same distance apart through the bend
	 * instead of pinching where the curve is tightest.
	 */
	function tunnelFrame(g, t)
	{
		var px = cubic(g.p0x, g.c1x, g.c2x, g.p3x, t);
		var py = cubic(g.p0y, g.c1y, g.c2y, g.p3y, t);
		var dx = cubicDeriv(g.p0x, g.c1x, g.c2x, g.p3x, t);
		var dy = cubicDeriv(g.p0y, g.c1y, g.c2y, g.p3y, t);
		var len = Math.sqrt(dx * dx + dy * dy);

		if (len < 1e-9)
		{
			dx = 1; dy = 0; len = 1;
		}

		return {x: px, y: py, nx: -dy / len, ny: dx / len};
	};

	/**
	 * A point on one end opening. The ellipse is the tube's circular mouth
	 * projected: full radius across the tube, foreshortened along it, so it
	 * stays square to the tunnel wherever the bow has tilted that end.
	 */
	function tunnelEllipsePoint(f, r, a, d)
	{
		// n is across the tube; (n.y, -n.x) is the unit tangent along it.
		return [f.x + f.nx * r * Math.cos(a) + f.ny * r * d * Math.sin(a),
			f.y + f.ny * r * Math.cos(a) - f.nx * r * d * Math.sin(a)];
	};

	function tunnelEllipseTangent(f, r, a, d)
	{
		return [-f.nx * r * Math.sin(a) + f.ny * r * d * Math.cos(a),
			-f.ny * r * Math.sin(a) - f.nx * r * d * Math.cos(a)];
	};

	/**
	 * Emits the opening from a0 to a1 as quadrant cubics, continuing from the
	 * current point. Runs either way round, since arcHandle carries the sign
	 * of the sweep, which is what lets the outline trace one end forwards and
	 * the other backwards.
	 */
	function tunnelEllipseArc(c, f, r, a0, a1, d)
	{
		var steps = Math.max(1, Math.round(Math.abs(a1 - a0) / (Math.PI / 2)));
		var step = (a1 - a0) / steps;
		var k = arcHandle(step);

		for (var i = 0; i < steps; i++)
		{
			var a = a0 + step * i;
			var b = a + step;
			var pa = tunnelEllipsePoint(f, r, a, d);
			var ta = tunnelEllipseTangent(f, r, a, d);
			var pb = tunnelEllipsePoint(f, r, b, d);
			var tb = tunnelEllipseTangent(f, r, b, d);

			c.curveTo(pa[0] + ta[0] * k, pa[1] + ta[1] * k,
				pb[0] - tb[0] * k, pb[1] - tb[1] * k, pb[0], pb[1]);
		}
	};

	mxShapeOliabakTunnel.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return;
		}

		installTunnelSync(this);
		scheduleTunnelMouths(this);

		var g = this.getTunnelGeometry(this.style, x, y, w, h);
		var r = g.thick / 2;
		var shading = Math.max(0, Math.min(1,
			mxUtils.getValue(this.style, 'tunnelShading', 0)));
		var ends = mxUtils.getValue(this.style, 'tunnelEnds', '1') != '0';
		var endD = g.endDepth;

		var upper = [], lower = [];

		for (var i = 0; i <= TUNNEL_STEPS; i++)
		{
			var f = tunnelFrame(g, i / TUNNEL_STEPS);
			upper.push([f.x + f.nx * r, f.y + f.ny * r]);
			lower.push([f.x - f.nx * r, f.y - f.ny * r]);
		}

		var f0 = tunnelFrame(g, 0);
		var f1 = tunnelFrame(g, 1);

		var fill = mxUtils.getValue(this.style,
			mxConstants.STYLE_FILLCOLOR, this.fill);

		if (shading > 0 && fill != null && fill != mxConstants.NONE &&
			mxUtils.getValue(this.style, mxConstants.STYLE_GRADIENTCOLOR) == null)
		{
			// Across the tube rather than along it, which is what turns a flat
			// band into a round surface. A single linear gradient is an
			// approximation once the tunnel bows, but it holds at the
			// curvatures this shape allows, and it costs one fill instead of
			// the three an opaque shape could have used. That matters because
			// the default style is half transparent and stacked fills would
			// read as darker patches where they overlapped.
			c.setGradient(shade(fill, 0.5 * shading), shade(fill, -0.34 * shading),
				x, y, w, h, mxConstants.DIRECTION_SOUTH, 1, 1);
		}

		// One filled layer. The silhouette bulges out around the far half of
		// each opening rather than stopping at a flat chord, which is what the
		// outer edge of a real tube's mouth does. Without it the ellipse
		// stroke encloses a sliver of bare background at each end.
		c.begin();
		c.moveTo(upper[0][0], upper[0][1]);

		for (var i = 1; i <= TUNNEL_STEPS; i++)
		{
			c.lineTo(upper[i][0], upper[i][1]);
		}

		if (ends)
		{
			tunnelEllipseArc(c, f1, r, 0, Math.PI, endD);
		}
		else
		{
			c.lineTo(lower[TUNNEL_STEPS][0], lower[TUNNEL_STEPS][1]);
		}

		for (var i = TUNNEL_STEPS - 1; i >= 0; i--)
		{
			c.lineTo(lower[i][0], lower[i][1]);
		}

		if (ends)
		{
			tunnelEllipseArc(c, f0, r, Math.PI, 2 * Math.PI, endD);
		}

		c.close();

		// The two mouths are holes in the fill, not faces drawn over it. The
		// outline above runs clockwise, so tracing each opening the other way
		// leaves it empty under the nonzero fill rule.
		//
		// This is what makes a connector read as going through the tube
		// rather than over it: put the tunnel in front of the line and the
		// wall hides the line along its length while both openings let it
		// show, so it enters one end, disappears inside, and comes out the
		// other. The openings are then closed off from behind by the
		// tunnelMouths cell, so a device sent to the back is hidden by them
		// rather than showing through.
		if (ends)
		{
			// Traced from 2pi down to 0, which is the opposite winding to the
			// outline above. Under the nonzero fill rule a subpath only
			// becomes a hole when it runs against the enclosing path; running
			// it the same way just fills it again, which is what happened
			// when these were first written.
			var h0 = tunnelEllipsePoint(f0, r, 0, endD);
			c.moveTo(h0[0], h0[1]);
			tunnelEllipseArc(c, f0, r, 2 * Math.PI, 0, endD);
			c.close();

			var h1 = tunnelEllipsePoint(f1, r, 0, endD);
			c.moveTo(h1[0], h1[1]);
			tunnelEllipseArc(c, f1, r, 2 * Math.PI, 0, endD);
			c.close();
		}

		c.fill();

		c.setStrokeColor(mxUtils.getValue(this.style,
			mxConstants.STYLE_STROKECOLOR, this.stroke));

		if (ends)
		{
			// Full ellipses, stroked and not filled, so both ends read as
			// openings you can see through and the fill alpha still lands
			// exactly once across the whole shape.
			this.paintOpening(c, f0, r, endD);
			this.paintOpening(c, f1, r, endD);
		}
		else
		{
			c.begin();
			c.moveTo(upper[0][0], upper[0][1]);
			c.lineTo(lower[0][0], lower[0][1]);
			c.moveTo(upper[TUNNEL_STEPS][0], upper[TUNNEL_STEPS][1]);
			c.lineTo(lower[TUNNEL_STEPS][0], lower[TUNNEL_STEPS][1]);
			c.stroke();
		}

		// The walls are stroked as two open paths rather than as the outline
		// of the filled shape, so no chord is drawn across either opening.
		var wall = function(pts)
		{
			c.begin();
			c.moveTo(pts[0][0], pts[0][1]);

			for (var i = 1; i < pts.length; i++)
			{
				c.lineTo(pts[i][0], pts[i][1]);
			}

			c.stroke();
		};

		wall(upper);
		wall(lower);
	};

	mxShapeOliabakTunnel.prototype.paintOpening = function(c, f, r, d)
	{
		c.begin();

		var p = tunnelEllipsePoint(f, r, 0, d);
		c.moveTo(p[0], p[1]);
		tunnelEllipseArc(c, f, r, 0, 2 * Math.PI, d);
		c.close();
		c.stroke();
	};

	/**
	 * The two mouths, plus the top and bottom of the tube at its midpoint.
	 * Computed rather than declared because the midpoints move with the bow.
	 */
	mxShapeOliabakTunnel.prototype.getConstraints = function(style, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return [];
		}

		var g = this.getTunnelGeometry(style, 0, 0, w, h);
		var mid = (g.cy - g.apex) / h;
		var r = g.thick / 2 / h;

		return [
			new mxConnectionConstraint(new mxPoint(0, 0.5), false),
			new mxConnectionConstraint(new mxPoint(1, 0.5), false),
			new mxConnectionConstraint(new mxPoint(0.5, mid - r), false),
			new mxConnectionConstraint(new mxPoint(0.5, mid + r), false)
		];
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.tunnel', mxShapeOliabakTunnel);

	// Compatibility alias. curvedPipe was this shape's name for a few hours
	// before it was reworked into a tunnel, and diagrams drawn in that window
	// should still open rather than showing an unknown-shape box.
	mxCellRenderer.registerShape('mxgraph.oliabak.curvedPipe', mxShapeOliabakTunnel);

	// ---------------------------------------------------------------------
	// Tunnel mouths: the interior seen through each opening
	// ---------------------------------------------------------------------

	/**
	 * Fills the two openings of a tunnel and nothing else. It is drawn from
	 * the same style keys as the tunnel, so it needs no geometry of its own
	 * beyond a copy of the tunnel's cell bounds, which the sync below keeps
	 * current.
	 */
	function mxShapeOliabakTunnelMouths(bounds, fill, stroke, strokewidth)
	{
		mxShape.call(this);
		this.bounds = bounds;
		this.fill = fill;
		this.stroke = stroke;
		this.strokewidth = (strokewidth != null) ? strokewidth : 1;
	};

	mxUtils.extend(mxShapeOliabakTunnelMouths, mxShape);

	mxShapeOliabakTunnelMouths.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		if (!(w > 0) || !(h > 0) ||
			mxUtils.getValue(this.style, 'tunnelEnds', '1') == '0')
		{
			return;
		}

		var g = mxShapeOliabakTunnel.prototype.getTunnelGeometry(this.style, x, y, w, h);
		var r = g.thick / 2;
		var frames = [tunnelFrame(g, 0), tunnelFrame(g, 1)];
		// The near end is the cell's fill, which draw.io has already resolved
		// (a 'default' becomes the page colour). The far end is its own key:
		// absent means the same as the near end, 'off' means not painted.
		var far = mxUtils.getValue(this.style, 'tunnelFarFill', null);
		var fills = [this.fill, (far == null) ? this.fill : ((far == 'off') ? null : far)];

		for (var i = 0; i < frames.length; i++)
		{
			if (fills[i] == null || fills[i] == mxConstants.NONE)
			{
				continue;
			}

			c.setFillColor(fills[i]);
			var p = tunnelEllipsePoint(frames[i], r, 0, g.endDepth);
			c.begin();
			c.moveTo(p[0], p[1]);
			tunnelEllipseArc(c, frames[i], r, 0, 2 * Math.PI, g.endDepth);
			c.close();
			c.fill();
		}
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.tunnelMouths', mxShapeOliabakTunnelMouths);

	var TUNNEL_MOUTHS = 'mxgraph.oliabak.tunnelMouths';

	// Styles are read from the model, not the view: the sync runs before the
	// view has caught up with the edit, and the view's copy is one step stale.
	function isTunnelBody(graph, cell)
	{
		if (cell == null || !graph.getModel().isVertex(cell))
		{
			return false;
		}

		var shape = graph.getCellStyle(cell)[mxConstants.STYLE_SHAPE];

		return shape == 'mxgraph.oliabak.tunnel' || shape == 'mxgraph.oliabak.curvedPipe';
	};

	function isTunnelMouths(graph, cell)
	{
		return cell != null && graph.getModel().isVertex(cell) &&
			graph.getCellStyle(cell)[mxConstants.STYLE_SHAPE] == TUNNEL_MOUTHS;
	};

	/**
	 * The colours of the two openings, each null for no interior at that end.
	 * 'default' is passed through as the word: draw.io resolves it to the
	 * page colour when the companion's fill is read, light or dark theme
	 * alike. The far end follows the near one unless set on its own.
	 *
	 * 'none' has to be read off the raw style, because the stylesheet drops
	 * any key set to none while resolving, and it would read as unset.
	 */
	function tunnelInteriorColors(graph, cell)
	{
		var raw = graph.getModel().getStyle(cell) || '';
		var style = graph.getCellStyle(cell);
		var read = function(key)
		{
			if (new RegExp('(^|;)' + key + '=none(;|$)').test(raw))
			{
				return null;
			}

			var v = mxUtils.getValue(style, key, 'default');

			return (v == '') ? 'default' : v;
		};

		var near = read('tunnelInteriorColor');
		var far = read('tunnelInteriorColor2');

		return {near: near, far: (far == 'default') ? near : far};
	};

	/**
	 * Every mouths cell that claims the given tunnel. The tunnel's own parent
	 * is tried first; the whole model only if that finds nothing, which is
	 * the case after a tunnel is deleted or moved into a group.
	 */
	function tunnelMouthsOf(graph, body)
	{
		var model = graph.getModel();
		var found = [];
		var parent = model.getParent(body);

		if (parent != null)
		{
			for (var i = 0; i < model.getChildCount(parent); i++)
			{
				var child = model.getChildAt(parent, i);

				if (isTunnelMouths(graph, child) &&
					graph.getCellStyle(child)['tunnelOf'] == body.id)
				{
					found.push(child);
				}
			}
		}

		if (found.length == 0 && model.cells != null)
		{
			for (var id in model.cells)
			{
				var cell = model.cells[id];

				if (isTunnelMouths(graph, cell) &&
					graph.getCellStyle(cell)['tunnelOf'] == body.id)
				{
					found.push(cell);
				}
			}
		}

		return found;
	};

	/**
	 * The mouths cell's style is the tunnel's own with the shape swapped, so
	 * bow, width, end depth, direction, flips and opacity all carry over,
	 * plus what makes it a companion rather than a shape in its own right:
	 * locked so it can never be picked, and transparent to the pointer so a
	 * click in an opening reaches whatever is behind.
	 */
	function tunnelMouthsStyle(graph, body)
	{
		var st = graph.getModel().getStyle(body) || '';
		var colors = tunnelInteriorColors(graph, body);
		var set = {shape: TUNNEL_MOUTHS, tunnelOf: body.id, locked: '1',
			fillColor: (colors.near != null) ? colors.near : mxConstants.NONE,
			tunnelFarFill: (colors.far == null) ? 'off' :
				((colors.far == colors.near) ? null : colors.far),
			strokeColor: mxConstants.NONE,
			gradientColor: mxConstants.NONE, shadow: '0', glass: '0',
			pointerEvents: '0', connectable: '0', noLabel: '1',
			tunnelInteriorColor: null, tunnelInteriorColor2: null};

		for (var key in set)
		{
			st = mxUtils.setStyle(st, key, set[key]);
		}

		return st;
	};

	function sameGeometry(a, b)
	{
		return a != null && b != null && a.x == b.x && a.y == b.y &&
			a.width == b.width && a.height == b.height;
	};

	/**
	 * Brings one tunnel's mouths cell into line: created if the tunnel wants
	 * an interior and has none, removed if it no longer does, otherwise kept
	 * in the tunnel's parent, below the tunnel, at the tunnel's bounds and
	 * with its style.
	 *
	 * A new mouths cell goes to the bottom of the parent, not just under the
	 * tunnel. Everything already drawn therefore stays in front of the
	 * interior, so a line already running through the tube keeps showing in
	 * the openings, and only what is sent to the back from then on goes
	 * behind the mouths. That is the layering people expect: to back means
	 * behind the hole.
	 */
	function syncTunnelMouths(graph, body)
	{
		var model = graph.getModel();

		if (!model.contains(body))
		{
			return;
		}

		var found = tunnelMouthsOf(graph, body);
		var style = graph.getCellStyle(body);
		var colors = tunnelInteriorColors(graph, body);
		var wants = (colors.near != null || colors.far != null) &&
			mxUtils.getValue(style, 'tunnelEnds', '1') != '0';

		// One companion at most. Extras come from a copied group carrying a
		// mouths cell whose tunnel was also copied.
		for (var i = (wants ? 1 : 0); i < found.length; i++)
		{
			model.remove(found[i]);
		}

		if (!wants)
		{
			return;
		}

		var parent = model.getParent(body);
		var geo = model.getGeometry(body);
		var plate = found[0];

		if (plate == null)
		{
			plate = new mxCell('', geo.clone(), tunnelMouthsStyle(graph, body));
			plate.setVertex(true);
			plate.setConnectable(false);
			model.add(parent, plate, 0);

			return;
		}

		if (model.getParent(plate) != parent)
		{
			model.add(parent, plate, 0);
		}
		else if (parent.getIndex(plate) > parent.getIndex(body))
		{
			model.add(parent, plate, parent.getIndex(body));
		}

		if (!sameGeometry(model.getGeometry(plate), geo))
		{
			model.setGeometry(plate, geo.clone());
		}

		var st = tunnelMouthsStyle(graph, body);

		if (st != model.getStyle(plate))
		{
			model.setStyle(plate, st);
		}
	};

	/**
	 * A mouths cell that arrived on its own, typically inside a pasted group,
	 * still names the tunnel it was copied from. If a tunnel next to it has
	 * no companion yet it is adopted by that one; otherwise it is dropped.
	 */
	function adoptTunnelMouths(graph, plate)
	{
		var model = graph.getModel();

		if (!model.contains(plate))
		{
			return;
		}

		var parent = model.getParent(plate);
		var ownerId = graph.getCellStyle(plate)['tunnelOf'];

		for (var i = 0; i < model.getChildCount(parent); i++)
		{
			var sibling = model.getChildAt(parent, i);

			if (isTunnelBody(graph, sibling))
			{
				if (sibling.id == ownerId)
				{
					return;
				}

				var others = tunnelMouthsOf(graph, sibling);

				if (others.length == 0 || (others.length == 1 && others[0] == plate))
				{
					model.setStyle(plate, mxUtils.setStyle(model.getStyle(plate) || '',
						'tunnelOf', sibling.id));

					return;
				}
			}
		}

		model.remove(plate);
	};

	/**
	 * Installed once per graph, on the first tunnel painted in it. Hooks
	 * BEFORE_UNDO, as draw.io's own style sync does, so the companion's
	 * changes join the edit that caused them and one undo reverts both.
	 * Undo and redo never fire it, so the companion is never touched twice.
	 *
	 * Skipped on a disabled graph: the sidebar draws its thumbnails in one,
	 * and a lightbox is one, and neither should grow cells.
	 */
	function installTunnelSync(shape)
	{
		if (shape.state == null)
		{
			return;
		}

		var graph = shape.state.view.graph;

		if (graph == null || graph.__oliabakTunnelSync ||
			typeof mxStyleChange === 'undefined')
		{
			return;
		}

		graph.__oliabakTunnelSync = true;

		graph.getModel().addListener(mxEvent.BEFORE_UNDO, function(sender, evt)
		{
			if (!graph.isEnabled())
			{
				return;
			}

			var edit = evt.getProperty('edit');
			var changes = (edit != null) ? edit.changes : null;

			if (changes == null)
			{
				return;
			}

			var model = graph.getModel();
			var bodies = {}, removed = {}, strays = {};

			// Snapshot the length: the sync below appends to this list.
			var n = changes.length;

			for (var i = 0; i < n; i++)
			{
				var ch = changes[i];
				var cell = null;

				if (ch instanceof mxStyleChange || ch instanceof mxGeometryChange)
				{
					cell = ch.cell;
				}
				else if (ch instanceof mxChildChange)
				{
					cell = ch.child;

					if (cell != null && ch.parent == null && isTunnelBody(graph, cell))
					{
						removed[cell.id] = cell;
						continue;
					}

					if (cell != null && ch.previous == null)
					{
						// Arrived from a paste, a drop or a clone. Its children
						// came along inside it without changes of their own, so
						// they are walked here: a pasted group carries copies of
						// both the tunnel and its companion.
						collect(cell);
						continue;
					}
				}

				if (cell != null && isTunnelBody(graph, cell))
				{
					bodies[cell.id] = cell;
				}
			}

			function collect(cell)
			{
				if (isTunnelMouths(graph, cell))
				{
					strays[cell.id] = cell;
				}
				else if (isTunnelBody(graph, cell))
				{
					bodies[cell.id] = cell;
				}

				for (var i = 0; i < model.getChildCount(cell); i++)
				{
					collect(model.getChildAt(cell, i));
				}
			};

			for (var id in removed)
			{
				var plates = tunnelMouthsOf(graph, removed[id]);

				for (var i = 0; i < plates.length; i++)
				{
					if (model.contains(plates[i]))
					{
						model.remove(plates[i]);
					}
				}
			}

			for (var id in strays)
			{
				adoptTunnelMouths(graph, strays[id]);
			}

			for (var id in bodies)
			{
				syncTunnelMouths(graph, bodies[id]);
			}
		});
	};

	/**
	 * Whether the tunnel's companion is missing or no longer matches it.
	 * A mismatch is a companion saved by an earlier build, whose style is
	 * only otherwise brought up to date when the tunnel is next edited.
	 */
	function tunnelMouthsStale(graph, cell)
	{
		var colors = tunnelInteriorColors(graph, cell);
		var wants = colors.near != null || colors.far != null;
		var found = tunnelMouthsOf(graph, cell);

		if (!wants)
		{
			return found.length > 0;
		}

		return found.length != 1 ||
			graph.getModel().getStyle(found[0]) != tunnelMouthsStyle(graph, cell) ||
			!sameGeometry(graph.getModel().getGeometry(found[0]),
				graph.getModel().getGeometry(cell));
	};

	/**
	 * A tunnel painted without a companion, or with an out-of-date one, is
	 * put right once, outside the paint cycle. This covers diagrams drawn
	 * before the mouths existed or saved by an earlier build of them, and
	 * the first tunnel dropped in a session, whose drop happened before the
	 * sync above was installed.
	 */
	function scheduleTunnelMouths(shape)
	{
		if (shape.state == null || shape.__oliabakMouthsChecked)
		{
			return;
		}

		shape.__oliabakMouthsChecked = true;
		var graph = shape.state.view.graph;
		var cell = shape.state.cell;

		if (graph == null || !graph.isEnabled() || !tunnelMouthsStale(graph, cell))
		{
			return;
		}

		window.setTimeout(function()
		{
			var model = graph.getModel();

			if (!model.contains(cell) || !tunnelMouthsStale(graph, cell))
			{
				return;
			}

			model.beginUpdate();

			try
			{
				syncTunnelMouths(graph, cell);
			}
			finally
			{
				model.endUpdate();
			}
		}, 0);
	};

	// ---------------------------------------------------------------------
	// Arc chevron
	// ---------------------------------------------------------------------

	/**
	 * One slice of a ring, with a chevron head and a matching notch cut into
	 * the tail, so consecutive slices interlock the way the stages of a cycle
	 * diagram do.
	 *
	 * The circle is derived from the cell bounds rather than from the slice,
	 * so every stage of a ring is the same cell geometry and differs only in
	 * startAngle. Dropping six of them on the same spot gives a closed ring
	 * with no arithmetic, which is what makes the stage-count presets possible.
	 *
	 * The label is drawn along the slice's own mid-radius arc through an SVG
	 * textPath, the technique grapheditor/Shapes.js uses for curvedText. The
	 * style therefore carries noLabel=1: the cell's ordinary label would
	 * otherwise be painted flat on top of the curved one.
	 */
	function mxShapeOliabakArcChevron(bounds, fill, stroke, strokewidth)
	{
		mxShape.call(this);
		this.bounds = bounds;
		this.fill = fill;
		this.stroke = stroke;
		this.strokewidth = (strokewidth != null) ? strokewidth : 1;
	};

	mxUtils.extend(mxShapeOliabakArcChevron, mxShape);

	mxShapeOliabakArcChevron.prototype.customProperties = [
		{name: 'startAngle', dispName: 'Start Angle', type: 'float', min: -360,
			max: 360, defVal: -90},
		{name: 'sweep', dispName: 'Sweep', type: 'float', min: 2, max: 355,
			defVal: 55},
		{name: 'ringWidth', dispName: 'Ring Width', type: 'float', min: 0.05,
			max: 0.95, defVal: 0.34},
		{name: 'notch', dispName: 'Chevron Depth', type: 'float', min: -45,
			max: 45, defVal: 11},
		{name: 'labelPos', dispName: 'Label Radius', type: 'float', min: 0,
			max: 1, defVal: 0.5},
		{name: 'labelFlip', dispName: 'Label Direction', type: 'enum',
			defVal: 'auto', enumList: [{val: 'auto', dispName: 'Automatic'},
				{val: 'normal', dispName: 'Along Arc'},
				{val: 'reversed', dispName: 'Reversed'}]}
	];

	mxShapeOliabakArcChevron.prototype.getArcGeometry = function(style, x, y, w, h)
	{
		var sweep = Math.max(2, Math.min(355, mxUtils.getValue(style, 'sweep', 55)));
		var rw = Math.max(0.05, Math.min(0.95,
			mxUtils.getValue(style, 'ringWidth', 0.34)));
		var a0 = mxUtils.getValue(style, 'startAngle', -90) * Math.PI / 180;
		var notch = Math.max(-45, Math.min(45,
			mxUtils.getValue(style, 'notch', 11))) * Math.PI / 180;

		var ro = Math.min(w, h) / 2;

		return {
			cx: x + w / 2, cy: y + h / 2,
			ro: ro, ri: ro * (1 - rw),
			a0: a0, a1: a0 + sweep * Math.PI / 180,
			notch: notch
		};
	};

	/**
	 * The slice outline as a path description: an outer arc, the chevron head,
	 * an inner arc back, then the tail notch. Returned rather than drawn so
	 * the same geometry can measure the box the slice occupies.
	 */
	function arcChevronOutline(g)
	{
		var rm = (g.ri + g.ro) / 2;
		var pts = [];

		function P(r, a)
		{
			return [g.cx + Math.cos(a) * r, g.cy + Math.sin(a) * r];
		};

		function sample(r, from, to)
		{
			var steps = Math.max(2, Math.ceil(Math.abs(to - from) / (Math.PI / 24)));

			for (var i = 0; i <= steps; i++)
			{
				pts.push(P(r, from + (to - from) * i / steps));
			}
		};

		sample(g.ro, g.a0, g.a1);
		pts.push(P(rm, g.a1 + g.notch));
		pts.push(P(g.ri, g.a1));
		sample(g.ri, g.a1, g.a0);
		pts.push(P(rm, g.a0 + g.notch));

		return {pts: pts, rm: rm, P: P};
	};

	mxShapeOliabakArcChevron.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return;
		}

		var r = figureRectFor(this, x, y, w, h);
		var g = this.getArcGeometry(this.style, r.x, r.y, r.w, r.h);
		var o = arcChevronOutline(g);
		var rm = o.rm, P = o.P;

		function emitArc(rr, from, to)
		{
			var segs = arcCurves(rr, from, to);

			for (var i = 0; i < segs.length; i++)
			{
				var t = segs[i];
				c.curveTo(g.cx + t[0], g.cy + t[1], g.cx + t[2], g.cy + t[3],
					g.cx + t[4], g.cy + t[5]);
			}
		};

		// Outer wall, chevron head, inner wall back, then the tail notch. Head
		// and tail carry the same angular offset, which is what makes the head
		// of one slice sit exactly inside the tail of the next.
		var p = P(g.ro, g.a0);
		c.begin();
		c.moveTo(p[0], p[1]);
		emitArc(g.ro, g.a0, g.a1);
		p = P(rm, g.a1 + g.notch);
		c.lineTo(p[0], p[1]);
		p = P(g.ri, g.a1);
		c.lineTo(p[0], p[1]);
		emitArc(g.ri, g.a1, g.a0);
		p = P(rm, g.a0 + g.notch);
		c.lineTo(p[0], p[1]);
		c.close();
		c.fillAndStroke();

		this.paintArcLabel(c, r.x, r.y, r.w, r.h);
	};

	/**
	 * Renders the label along the slice's own arc. Writes SVG directly rather
	 * than going through the canvas, so the group it creates has to be
	 * released on every repaint and in destroy.
	 */
	mxShapeOliabakArcChevron.prototype.paintArcLabel = function(c, x, y, w, h)
	{
		this.releaseLabel();

		if (this.state == null || c.root == null ||
			typeof c.createElement !== 'function')
		{
			return;
		}

		var graph = this.state.view.graph;

		// The cell editor shows the raw string, so the curved copy would
		// double up behind it.
		if (graph.cellEditor != null &&
			graph.cellEditor.editingCell == this.state.cell)
		{
			return;
		}

		var label = graph.convertValueToString(this.state.cell);

		if (label == null || label.length == 0)
		{
			return;
		}

		var g = this.getArcGeometry(this.style, x, y, w, h);
		var t = Math.max(0, Math.min(1, mxUtils.getValue(this.style, 'labelPos', 0.5)));
		var r = g.ri + (g.ro - g.ri) * t;
		var flip = mxUtils.getValue(this.style, 'labelFlip', 'auto');
		var a0 = g.a0, a1 = g.a1;

		if (flip == 'reversed' || (flip == 'auto' &&
			Math.sin((a0 + a1) / 2) > 0))
		{
			// The slice faces downwards, where text laid along the arc would
			// come out upside down. Running the path the other way puts it the
			// right way up on the inside of the arc instead.
			a0 = g.a1;
			a1 = g.a0;
		}

		var s = c.state;
		var sc = s.scale;
		var cx = (g.cx + s.dx) * sc;
		var cy = (g.cy + s.dy) * sc;
		var rr = r * sc;
		var x0 = cx + Math.cos(a0) * rr, y0 = cy + Math.sin(a0) * rr;
		var x1 = cx + Math.cos(a1) * rr, y1 = cy + Math.sin(a1) * rr;
		var span = Math.abs(a1 - a0);
		var large = (span > Math.PI) ? 1 : 0;
		var sweepFlag = (a1 > a0) ? 1 : 0;

		var d = 'M ' + c.format(x0) + ' ' + c.format(y0) + ' A ' + c.format(rr) +
			' ' + c.format(rr) + ' 0 ' + large + ' ' + sweepFlag + ' ' +
			c.format(x1) + ' ' + c.format(y1);

		var pathId = (c.idPrefix || '') + 'oac-' + mxObjectIdentity.get(this);
		var useBaseUrl = !mxClient.IS_CHROMEAPP && c.root.ownerDocument == document;
		var href = (useBaseUrl ? c.getBaseUrl().replace(/([\(\)])/g, '\\$1') : '') +
			'#' + pathId;

		var group = c.createElement('g');

		if (s.transform != null && s.transform.length > 0)
		{
			group.setAttribute('transform', s.transform);
		}

		if (s.alpha < 1)
		{
			group.setAttribute('opacity', s.alpha);
		}

		var defs = c.createElement('defs');
		var path = c.createElement('path');
		path.setAttribute('id', pathId);
		path.setAttribute('d', d);
		defs.appendChild(path);
		group.appendChild(defs);

		var text = c.createElement('text');
		var fontStyle = mxUtils.getValue(this.style, mxConstants.STYLE_FONTSTYLE, 0);

		text.setAttribute('font-size', (mxUtils.getValue(this.style,
			mxConstants.STYLE_FONTSIZE, mxConstants.DEFAULT_FONTSIZE) * sc) + 'px');
		text.setAttribute('font-family', mxUtils.parseCssFontFamily(mxUtils.getValue(
			this.style, mxConstants.STYLE_FONTFAMILY, mxConstants.DEFAULT_FONTFAMILY)));
		text.setAttribute('fill', mxUtils.getValue(this.style,
			mxConstants.STYLE_FONTCOLOR, '#000000'));
		text.setAttribute('text-anchor', 'middle');
		text.setAttribute('dominant-baseline', 'central');

		if ((fontStyle & mxConstants.FONT_BOLD) == mxConstants.FONT_BOLD)
		{
			text.setAttribute('font-weight', 'bold');
		}

		if ((fontStyle & mxConstants.FONT_ITALIC) == mxConstants.FONT_ITALIC)
		{
			text.setAttribute('font-style', 'italic');
		}

		var textPath = c.createElement('textPath');
		textPath.setAttribute('startOffset', '50%');
		textPath.setAttribute('href', href);

		if (useBaseUrl)
		{
			textPath.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', href);
		}

		mxUtils.write(textPath, label);
		text.appendChild(textPath);
		group.appendChild(text);
		c.root.appendChild(group);
		this._arcLabelGroup = group;
	};

	mxShapeOliabakArcChevron.prototype.releaseLabel = function()
	{
		if (this._arcLabelGroup != null && this._arcLabelGroup.parentNode != null)
		{
			this._arcLabelGroup.parentNode.removeChild(this._arcLabelGroup);
		}

		this._arcLabelGroup = null;
	};

	mxShapeOliabakArcChevron.prototype.destroy = function()
	{
		this.releaseLabel();
		mxShape.prototype.destroy.apply(this, arguments);
	};

	/**
	 * Midpoints of the outer wall, the inner wall and the two ends, so a
	 * callout can be attached to a stage.
	 */
	mxShapeOliabakArcChevron.prototype.getConstraints = function(style, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return [];
		}

		var g = this.getArcGeometry(style, 0, 0, w, h);
		var am = (g.a0 + g.a1) / 2;
		var rm = (g.ri + g.ro) / 2;
		var out = [];

		function add(r, a)
		{
			out.push(new mxConnectionConstraint(new mxPoint(
				(g.cx + Math.cos(a) * r) / w, (g.cy + Math.sin(a) * r) / h), false));
		};

		add(g.ro, am);
		add(g.ri, am);
		add(rm, g.a0 + g.notch);
		add(rm, g.a1 + g.notch);

		return out;
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.arcChevron',
		mxShapeOliabakArcChevron);

	// ---------------------------------------------------------------------
	// Infinity loop
	// ---------------------------------------------------------------------

	/**
	 * A DevOps figure eight: two circles joined by their two internal
	 * tangents, cut into chevron stages.
	 *
	 * The construction matters. Two equal circles have exactly two internal
	 * tangents, and those tangents cross each other at the midpoint between
	 * the centres. Because each tangent is given a whole stage of its own, the
	 * crossing lands in the middle of a stage rather than on a joint, which is
	 * how the mark is actually drawn: release passes over plan at the centre
	 * of both bands, not where they end.
	 *
	 * A lemniscate, which this used to be, cannot do that. Its self
	 * intersection is one point on one curve, so the two bands meet there
	 * instead of crossing through one another.
	 *
	 * Stage order runs diagonal, first lobe, diagonal, second lobe, so on the
	 * usual eight-stage list plan and release are the two diagonals and the
	 * colour split falls between test and release.
	 *
	 * The whole loop is one cell, because the stage count is meant to be a
	 * Format panel field and a style property cannot add or remove cells. The
	 * labels therefore come from the cell value, split on commas.
	 */
	function mxShapeOliabakInfinity(bounds, fill, stroke, strokewidth)
	{
		mxShape.call(this);
		this.bounds = bounds;
		this.fill = fill;
		this.stroke = stroke;
		this.strokewidth = (strokewidth != null) ? strokewidth : 1;
	};

	mxUtils.extend(mxShapeOliabakInfinity, mxShape);

	// Six is the floor: two arc stages per lobe either side of the two
	// diagonals. Below that a lobe carries a single stage and stops reading
	// as a cycle.
	mxShapeOliabakInfinity.prototype.customProperties = [
		{name: 'stages', dispName: 'Stages', type: 'int', min: 6, max: 24,
			defVal: 8},
		{name: 'bandWidth', dispName: 'Band Width', type: 'float', min: 0.06,
			max: 0.6, defVal: 0.3},
		{name: 'lobeGap', dispName: 'Lobe Spacing', type: 'float', min: 1.15,
			max: 3, defVal: 1.6},
		{name: 'notch', dispName: 'Chevron Depth', type: 'float', min: 0,
			max: 2.5, defVal: 0.85},
		{name: 'fillColor2', dispName: 'Second Half', type: 'color',
			defVal: '#22C55E'},
		{name: 'labelGap', dispName: 'Label Inset', type: 'float', min: 0,
			max: 0.45, defVal: 0.12}
	];

	var INFINITY_STEPS = 14;

	/**
	 * Circles of radius 1 centred at plus and minus 'gap', with the geometry
	 * of their internal tangents and a stage boundary table measured in arc
	 * length along the loop. Working in arc length rather than in an angle
	 * keeps the chevrons evenly proportioned where the straights meet the
	 * curves, and makes the notch offset a plain distance.
	 */
	mxShapeOliabakInfinity.prototype.getLoopGeometry = function(style, x, y, w, h)
	{
		var n = Math.max(6, Math.min(24,
			Math.round(mxUtils.getValue(style, 'stages', 8))));
		var hb = Math.max(0.06, Math.min(0.6,
			mxUtils.getValue(style, 'bandWidth', 0.3)));
		var gap = Math.max(1.15, Math.min(3,
			mxUtils.getValue(style, 'lobeGap', 1.6)));

		// The tangent from the origin touches a circle of radius 1 whose
		// centre is 'gap' away when sin(alpha) = 1 / gap.
		var sa = 1 / gap;
		var ca = Math.sqrt(1 - sa * sa);
		// Major arc: the way round that stays clear of the other circle.
		var arcSweep = Math.PI + 2 * Math.asin(sa);
		var arcLen = arcSweep;
		var tanLen = 2 * gap * ca;

		// Stage layout: one diagonal, the first lobe, the other diagonal, the
		// second lobe. The diagonals always take exactly one stage each, which
		// is what puts the crossing at their midpoints for any stage count.
		var kL = Math.ceil((n - 2) / 2);
		var kR = (n - 2) - kL;
		var bounds = [0, tanLen];

		for (var i = 1; i <= kL; i++)
		{
			bounds.push(tanLen + arcLen * i / kL);
		}

		bounds.push(2 * tanLen + arcLen);

		for (var i = 1; i <= kR; i++)
		{
			bounds.push(2 * tanLen + arcLen + arcLen * i / kR);
		}

		var halfW = gap + 1 + hb;
		var halfH = 1 + hb;

		return {
			n: n, hb: hb, gap: gap, sa: sa, ca: ca,
			arcLen: arcLen, tanLen: tanLen, arcSweep: arcSweep,
			total: 2 * arcLen + 2 * tanLen, bounds: bounds,
			notch: Math.max(0, Math.min(2.5, mxUtils.getValue(style, 'notch', 0.85))),
			cx: x + w / 2, cy: y + h / 2,
			sx: w / (2 * halfW), sy: h / (2 * halfH)
		};
	};

	/**
	 * Point and tangent at arc length s, in the unit space the geometry is
	 * built in, with y running upwards. Wraps, so a notch offset may run past
	 * either end.
	 */
	function loopAt(g, s)
	{
		var t = g.total;
		s = ((s % t) + t) % t;

		var gap = g.gap, sa = g.sa, ca = g.ca;

		// Tangent points, named for the circle and the side they sit on.
		var tr1x = gap * ca * ca, tr1y = gap * ca * sa;
		var tl1x = -tr1x, tl1y = -tr1y;

		if (s < g.tanLen)
		{
			// Diagonal from the right circle down to the left one.
			var f = s / g.tanLen;

			return {x: tr1x + (tl1x - tr1x) * f, y: tr1y + (tl1y - tr1y) * f,
				dx: -ca, dy: -sa};
		}

		s -= g.tanLen;

		if (s < g.arcLen)
		{
			// Left lobe, the long way round, so it clears the other circle.
			var th = Math.atan2(-ca, sa) - g.arcSweep * (s / g.arcLen);

			return {x: -gap + Math.cos(th), y: Math.sin(th),
				dx: Math.sin(th), dy: -Math.cos(th)};
		}

		s -= g.arcLen;

		if (s < g.tanLen)
		{
			// Diagonal back up from the left circle to the right one.
			var f = s / g.tanLen;
			var tl2x = -gap * ca * ca, tl2y = gap * ca * sa;
			var tr2x = gap * ca * ca, tr2y = -gap * ca * sa;

			return {x: tl2x + (tr2x - tl2x) * f, y: tl2y + (tr2y - tl2y) * f,
				dx: ca, dy: -sa};
		}

		s -= g.arcLen + g.tanLen - g.arcLen;
		var th2 = Math.atan2(-ca, -sa) + g.arcSweep * (s / g.arcLen);

		return {x: gap + Math.cos(th2), y: Math.sin(th2),
			dx: -Math.sin(th2), dy: Math.cos(th2)};
	};

	/**
	 * Maps a unit-space sample to the cell, and returns the screen-space unit
	 * normal. The normal has to be worked out after the scaling, not before,
	 * or a non-square cell would leave the band wider on one axis than the
	 * other.
	 */
	function loopFrame(g, s)
	{
		var p = loopAt(g, s);
		var px = g.cx + p.x * g.sx;
		// Unit space has y upwards and is mapped without a flip, which is
		// what puts the first lobe's stages top, left, bottom, the order the
		// mark is read in: code over build over test.
		var py = g.cy + p.y * g.sy;
		var dx = p.dx * g.sx;
		var dy = p.dy * g.sy;
		var len = Math.sqrt(dx * dx + dy * dy);

		if (len < 1e-9)
		{
			dx = 1; dy = 0; len = 1;
		}

		return {x: px, y: py, nx: -dy / len, ny: dx / len};
	};

	function loopPoint(g, s)
	{
		var p = loopAt(g, s);

		return [g.cx + p.x * g.sx, g.cy + p.y * g.sy];
	};

	/**
	 * The loop itself is a container and paints nothing. Its stages are part
	 * children, one per stage, so each label is a real cell value that a
	 * double click edits in place, and a single stage can be recoloured by
	 * alt-clicking it. The Stages field on this cell adds and removes those
	 * children through the sync listener below.
	 */
	mxShapeOliabakInfinity.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		installLoopSync(this);
		scheduleNormalise(this);
	};

	// The loop is a container that paints nothing of its own, and its two
	// lobes reach the edges of the cell, so the cell's own points are the
	// honest ones. Its stages carry points that follow the band.
	mxShapeOliabakInfinity.prototype.constraints = boxConstraints();

	mxCellRenderer.registerShape('mxgraph.oliabak.infinity', mxShapeOliabakInfinity);

	/**
	 * Style of the loop this cell belongs to: its parent's when it is a part
	 * of one, otherwise its own, so a segment that has been ungrouped still
	 * draws something sensible.
	 */
	function loopStyleFor(shape)
	{
		// The segment's own style. The container writes its parameters into
		// every child, so a child can be adjusted on its own and still follows
		// a change made on the container; the parent is never read here.
		return shape.style;
	};

	function isLoopCell(graph, cell)
	{
		var st = graph.getCurrentCellStyle(cell);
		var sh = (st != null) ? st[mxConstants.STYLE_SHAPE] : null;

		return sh == 'mxgraph.oliabak.infinity' || sh == 'mxgraph.oliabak.cycle';
	};

	/**
	 * One stage of the loop. Sized to the whole loop, like the arc chevron
	 * is sized to its whole ring, and told which stage it is by loopIndex.
	 */
	function mxShapeOliabakLoopSegment(bounds, fill, stroke, strokewidth)
	{
		mxShape.call(this);
		this.bounds = bounds;
		this.fill = fill;
		this.stroke = stroke;
		this.strokewidth = (strokewidth != null) ? strokewidth : 1;
	};

	mxUtils.extend(mxShapeOliabakLoopSegment, mxShape);

	mxShapeOliabakLoopSegment.prototype.customProperties = [
		{name: 'bandWidth', dispName: 'Band Width', type: 'float', min: 0.06,
			max: 0.6, defVal: 0.3},
		{name: 'notch', dispName: 'Chevron Depth', type: 'float', min: 0,
			max: 2.5, defVal: 0.85},
		{name: 'labelPos', dispName: 'Label Position', type: 'float', min: 0.05,
			max: 0.95, defVal: 0.5}
	];

	/**
	 * The outline of one stage as a point ring, used both to paint it and to
	 * work out the box it actually occupies.
	 */
	function loopSegmentOutline(g, k)
	{
		var notchDist = g.notch * g.hb;
		var hbx = g.hb * Math.min(g.sx, g.sy);
		var sa = g.bounds[k];
		var sb = (k + 1 < g.n) ? g.bounds[k + 1] : g.total;
		var outer = [], inner = [];

		for (var i = 0; i <= INFINITY_STEPS; i++)
		{
			var f = loopFrame(g, sa + (sb - sa) * i / INFINITY_STEPS);
			outer.push([f.x + f.nx * hbx, f.y + f.ny * hbx]);
			inner.push([f.x - f.nx * hbx, f.y - f.ny * hbx]);
		}

		var pts = outer.slice();
		pts.push(loopPoint(g, sb + notchDist));
		pts.push(inner[INFINITY_STEPS]);

		for (var i = INFINITY_STEPS - 1; i >= 0; i--)
		{
			pts.push(inner[i]);
		}

		pts.push(loopPoint(g, sa + notchDist));

		return pts;
	};

	function pointsBBox(pts)
	{
		var x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;

		for (var i = 0; i < pts.length; i++)
		{
			x1 = Math.min(x1, pts[i][0]); x2 = Math.max(x2, pts[i][0]);
			y1 = Math.min(y1, pts[i][1]); y2 = Math.max(y2, pts[i][1]);
		}

		return {x: x1, y: y1, width: Math.max(1, x2 - x1), height: Math.max(1, y2 - y1)};
	};

	/**
	 * Fraction of the whole figure that one stage occupies, as
	 * [x, y, width, height] in 0..1. Stored on the stage as segBox so the
	 * stage can be given a cell box that hugs it while still knowing the
	 * figure it belongs to.
	 */
	function loopSegmentFraction(style, k)
	{
		var g = mxShapeOliabakInfinity.prototype.getLoopGeometry(style, 0, 0, 1000, 1000);
		var bb = pointsBBox(loopSegmentOutline(g, k));

		return [bb.x / 1000, bb.y / 1000, bb.width / 1000, bb.height / 1000];
	};

	function arcChevronFraction(style)
	{
		var g = mxShapeOliabakArcChevron.prototype.getArcGeometry(style, 0, 0, 1000, 1000);
		var bb = pointsBBox(arcChevronOutline(g).pts);

		return [bb.x / 1000, bb.y / 1000, bb.width / 1000, bb.height / 1000];
	};

	/**
	 * Rebuilds the whole figure's rectangle from a stage's own bounds.
	 *
	 * A stage's cell box hugs the stage, which is what makes its selection
	 * outline and its resize handles belong to it rather than to the whole
	 * figure. segBox records where that box sits inside the figure, so the
	 * stage can still be drawn in the figure's frame. Moving the stage moves
	 * the frame with it, and resizing the stage scales the frame, so both
	 * gestures affect only that stage.
	 */
	function figureRectFor(shape, x, y, w, h)
	{
		var box = mxUtils.getValue(shape.style, 'segBox', null);

		if (box != null)
		{
			var f = String(box).split(',');

			if (f.length == 4)
			{
				var fx = parseFloat(f[0]), fy = parseFloat(f[1]);
				var fw = parseFloat(f[2]), fh = parseFloat(f[3]);

				if (fw > 0.0001 && fh > 0.0001 && !isNaN(fx) && !isNaN(fy))
				{
					var W = w / fw, H = h / fh;

					return {x: x - fx * W, y: y - fy * H, w: W, h: H};
				}
			}
		}

		// No segBox yet: an older diagram, or a stage that has just been
		// dropped. Fall back to the stage filling the figure, which is what
		// it used to mean, until the normalise pass writes one.
		return {x: x, y: y, w: w, h: h};
	};

	mxShapeOliabakLoopSegment.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return;
		}

		var loopStyle = loopStyleFor(this);
		var r = figureRectFor(this, x, y, w, h);
		var g = mxShapeOliabakInfinity.prototype.getLoopGeometry(loopStyle,
			r.x, r.y, r.w, r.h);
		var k = Math.max(0, Math.min(g.n - 1,
			Math.round(mxUtils.getValue(this.style, 'loopIndex', 0))));
		var pts = loopSegmentOutline(g, k);

		c.begin();
		c.moveTo(pts[0][0], pts[0][1]);

		for (var i = 1; i < pts.length; i++)
		{
			c.lineTo(pts[i][0], pts[i][1]);
		}

		c.close();
		c.fillAndStroke();

		this.paintSegmentLabel(c, g, k, loopStyle);
	};

	/**
	 * This stage's own label, along its own stretch of the centre line.
	 */
	mxShapeOliabakLoopSegment.prototype.paintSegmentLabel = function(c, g, k, loopStyle)
	{
		this.releaseLabel();

		if (this.state == null || c.root == null ||
			typeof c.createElement !== 'function')
		{
			return;
		}

		var graph = this.state.view.graph;

		if (graph.cellEditor != null &&
			graph.cellEditor.editingCell == this.state.cell)
		{
			return;
		}

		var text = graph.convertValueToString(this.state.cell);

		if (text == null || text.length == 0)
		{
			return;
		}

		var st = c.state;
		var sc = st.scale;
		var gap = Math.max(0, Math.min(0.45,
			mxUtils.getValue(loopStyle, 'labelGap', 0.12)));
		var s0 = g.bounds[k];
		var s1 = (k + 1 < g.n) ? g.bounds[k + 1] : g.total;
		var a = s0 + (s1 - s0) * gap;
		var b = s1 - (s1 - s0) * gap;
		var pa = loopPoint(g, a), pb = loopPoint(g, b);
		// Right to left stages get the path reversed, which keeps the text
		// upright instead of standing on its head.
		var reversed = pb[0] < pa[0];
		var d = '';

		for (var i = 0; i <= INFINITY_STEPS; i++)
		{
			var f = reversed ? (INFINITY_STEPS - i) / INFINITY_STEPS : i / INFINITY_STEPS;
			var pt = loopPoint(g, a + (b - a) * f);
			d += (i == 0 ? 'M ' : ' L ') + c.format((pt[0] + st.dx) * sc) + ' ' +
				c.format((pt[1] + st.dy) * sc);
		}

		var pathId = (c.idPrefix || '') + 'ols-' + mxObjectIdentity.get(this);
		var useBaseUrl = !mxClient.IS_CHROMEAPP && c.root.ownerDocument == document;
		var href = (useBaseUrl ? c.getBaseUrl().replace(/([\(\)])/g, '\\$1') : '') +
			'#' + pathId;
		var group = c.createElement('g');

		if (st.transform != null && st.transform.length > 0)
		{
			group.setAttribute('transform', st.transform);
		}

		var defs = c.createElement('defs');
		var path = c.createElement('path');
		path.setAttribute('id', pathId);
		path.setAttribute('d', d);
		defs.appendChild(path);
		group.appendChild(defs);

		var fontStyle = mxUtils.getValue(this.style, mxConstants.STYLE_FONTSTYLE, 0);
		var el = c.createElement('text');
		el.setAttribute('font-size', (mxUtils.getValue(this.style,
			mxConstants.STYLE_FONTSIZE, mxConstants.DEFAULT_FONTSIZE) * sc) + 'px');
		el.setAttribute('font-family', mxUtils.parseCssFontFamily(mxUtils.getValue(
			this.style, mxConstants.STYLE_FONTFAMILY, mxConstants.DEFAULT_FONTFAMILY)));
		el.setAttribute('fill', mxUtils.getValue(this.style,
			mxConstants.STYLE_FONTCOLOR, '#FFFFFF'));
		el.setAttribute('text-anchor', 'middle');
		el.setAttribute('dominant-baseline', 'central');

		if ((fontStyle & mxConstants.FONT_BOLD) == mxConstants.FONT_BOLD)
		{
			el.setAttribute('font-weight', 'bold');
		}

		if ((fontStyle & mxConstants.FONT_ITALIC) == mxConstants.FONT_ITALIC)
		{
			el.setAttribute('font-style', 'italic');
		}

		// Stage 0 is the diagonal that passes under the other one, and its
		// midpoint is exactly where the crossing covers it. Its label sits at
		// the near quarter instead, which is where the mark puts PLAN. Any
		// stage can override this with labelPos.
		var pos = Math.max(0.05, Math.min(0.95, mxUtils.getValue(this.style,
			'labelPos', (k == 0) ? 0.24 : 0.5)));

		var tp = c.createElement('textPath');
		tp.setAttribute('startOffset', Math.round(pos * 100) + '%');
		tp.setAttribute('href', href);

		if (useBaseUrl)
		{
			tp.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', href);
		}

		mxUtils.write(tp, text);
		el.appendChild(tp);
		group.appendChild(el);
		c.root.appendChild(group);
		this._segLabelGroup = group;
	};

	mxShapeOliabakLoopSegment.prototype.releaseLabel = function()
	{
		if (this._segLabelGroup != null && this._segLabelGroup.parentNode != null)
		{
			this._segLabelGroup.parentNode.removeChild(this._segLabelGroup);
		}

		this._segLabelGroup = null;
	};

	mxShapeOliabakLoopSegment.prototype.destroy = function()
	{
		this.releaseLabel();
		mxShape.prototype.destroy.apply(this, arguments);
	};

	/**
	 * The middle of the outer wall, the middle of the inner wall and the two
	 * notched ends: the same four a ring chevron gets. Read from the figure
	 * the stage belongs to rather than from the stage's own box, which only
	 * hugs the stage and is not the frame the band is built in.
	 */
	mxShapeOliabakLoopSegment.prototype.getConstraints = function(style, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return [];
		}

		var r = figureRectFor(this, 0, 0, w, h);
		var g = mxShapeOliabakInfinity.prototype.getLoopGeometry(
			loopStyleFor(this), r.x, r.y, r.w, r.h);
		var k = Math.max(0, Math.min(g.n - 1,
			Math.round(mxUtils.getValue(style, 'loopIndex', 0))));
		var sa = g.bounds[k];
		var sb = (k + 1 < g.n) ? g.bounds[k + 1] : g.total;
		var hbx = g.hb * Math.min(g.sx, g.sy);
		var f = loopFrame(g, (sa + sb) / 2);
		var notch = g.notch * g.hb;
		var pa = loopPoint(g, sa + notch);
		var pb = loopPoint(g, sb + notch);

		return [
			cp((f.x + f.nx * hbx) / w, (f.y + f.ny * hbx) / h),
			cp((f.x - f.nx * hbx) / w, (f.y - f.ny * hbx) / h),
			cp(pa[0] / w, pa[1] / h),
			cp(pb[0] / w, pb[1] / h)
		];
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.loopSegment', mxShapeOliabakLoopSegment);

	// ---------------------------------------------------------------------
	// Cycle ring container
	// ---------------------------------------------------------------------

	/**
	 * The ring equivalent of the loop: a container whose part children are
	 * arc chevrons, with the stage count on the container. The sync listener
	 * hands each child its start angle and sweep.
	 */
	function mxShapeOliabakCycle(bounds, fill, stroke, strokewidth)
	{
		mxShape.call(this);
		this.bounds = bounds;
		this.fill = fill;
		this.stroke = stroke;
		this.strokewidth = (strokewidth != null) ? strokewidth : 1;
	};

	mxUtils.extend(mxShapeOliabakCycle, mxShape);

	mxShapeOliabakCycle.prototype.customProperties = [
		{name: 'stages', dispName: 'Stages', type: 'int', min: 3, max: 24,
			defVal: 5},
		{name: 'ringWidth', dispName: 'Ring Width', type: 'float', min: 0.05,
			max: 0.95, defVal: 0.36},
		{name: 'notch', dispName: 'Chevron Depth', type: 'float', min: -45,
			max: 45, defVal: 11},
		{name: 'startAngle', dispName: 'Start Angle', type: 'float', min: -360,
			max: 360, defVal: -90}
	];

	mxShapeOliabakCycle.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		installLoopSync(this);
		scheduleNormalise(this);
	};

	/**
	 * Eight points around the outside of the ring and eight around the inside,
	 * so a callout attaches to the ring itself rather than to the corner of a
	 * box the ring never reaches. The inner circle moves with Ring Width.
	 */
	mxShapeOliabakCycle.prototype.getConstraints = function(style, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return [];
		}

		var ro = Math.min(w, h) / 2;
		var ri = ro * (1 - Math.max(0.05, Math.min(0.95,
			mxUtils.getValue(style, 'ringWidth', 0.36))));
		var out = [];

		for (var i = 0; i < 8; i++)
		{
			var a = i * Math.PI / 4;
			var ca = Math.cos(a), sa = Math.sin(a);
			out.push(cp((w / 2 + ca * ro) / w, (h / 2 + sa * ro) / h));
			out.push(cp((w / 2 + ca * ri) / w, (h / 2 + sa * ri) / h));
		}

		return out;
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.cycle', mxShapeOliabakCycle);

	// ---------------------------------------------------------------------
	// Stage count sync
	// ---------------------------------------------------------------------

	// Colours handed to stages the sync has to create. Contrasting enough to
	// read as separate steps; the user recolours from there.
	var STAGE_WHEEL = ['#1F6F8B', '#2E9E83', '#7BA23F', '#E2A32D',
		'#D96C3B', '#B5485D', '#7A5AA8', '#4A7FB5'];

	function loopChildren(graph, parent, childShape)
	{
		var model = graph.getModel();
		var kids = [];

		for (var i = 0; i < model.getChildCount(parent); i++)
		{
			var ch = model.getChildAt(parent, i);
			var cst = graph.getCurrentCellStyle(ch);

			if (cst != null && cst[mxConstants.STYLE_SHAPE] == childShape)
			{
				kids.push(ch);
			}
		}

		return kids;
	};

	function loopKind(graph, parent)
	{
		var pst = graph.getCurrentCellStyle(parent);
		var isRing = (pst[mxConstants.STYLE_SHAPE] == 'mxgraph.oliabak.cycle');

		return {
			style: pst, isRing: isRing,
			childShape: isRing ? 'mxgraph.oliabak.arcChevron' : 'mxgraph.oliabak.loopSegment',
			n: isRing ?
				Math.max(3, Math.min(24, Math.round(mxUtils.getValue(pst, 'stages', 5)))) :
				Math.max(6, Math.min(24, Math.round(mxUtils.getValue(pst, 'stages', 8))))
		};
	};

	/**
	 * Writes the container's parameters into one child's style. For a ring
	 * that is the child's slice of the circle; for a loop it is a copy of the
	 * loop parameters, so a segment that gets ungrouped still knows what loop
	 * it came from. Geometry is not touched here.
	 */
	function stageStyle(kind, st, k, n)
	{
		var pst = kind.style;

		if (kind.isRing)
		{
			var step = 360 / n;
			var a0 = mxUtils.getValue(pst, 'startAngle', -90) + k * step;
			st = mxUtils.setStyle(st, 'startAngle', Math.round(a0 * 100) / 100);
			st = mxUtils.setStyle(st, 'sweep', Math.round(step * 100) / 100);
			st = mxUtils.setStyle(st, 'notch', mxUtils.getValue(pst, 'notch', 11));
			st = mxUtils.setStyle(st, 'ringWidth', mxUtils.getValue(pst, 'ringWidth', 0.36));
		}
		else
		{
			st = mxUtils.setStyle(st, 'loopIndex', k);
			st = mxUtils.setStyle(st, 'stages', n);
			st = mxUtils.setStyle(st, 'bandWidth', mxUtils.getValue(pst, 'bandWidth', 0.3));
			st = mxUtils.setStyle(st, 'lobeGap', mxUtils.getValue(pst, 'lobeGap', 1.6));
			st = mxUtils.setStyle(st, 'notch', mxUtils.getValue(pst, 'notch', 0.85));
		}

		return st;
	};

	/**
	 * The stage's fractional box within the figure, and the cell box that
	 * hugs it. Computed from the style the stage will actually have, so the
	 * two always agree.
	 */
	function styleMap(st)
	{
		var out = {};
		var parts = String(st).split(';');

		for (var i = 0; i < parts.length; i++)
		{
			var eq = parts[i].indexOf('=');

			if (eq > 0)
			{
				out[parts[i].substring(0, eq)] = parts[i].substring(eq + 1);
			}
		}

		return out;
	};

	function stageBox(kind, st, k, n, geo)
	{
		var f = kind.isRing ? arcChevronFraction(styleMap(st)) :
			loopSegmentFraction(styleMap(st), k);

		return {
			frac: f,
			rect: new mxGeometry(f[0] * geo.width, f[1] * geo.height,
				Math.max(1, f[2] * geo.width), Math.max(1, f[3] * geo.height))
		};
	};

	/**
	 * A stage count change, or a stage added or removed by hand. Adds or
	 * drops children to match, re-indexes every stage and puts each one back
	 * on the figure. Labels and colours survive; positions do not, which is
	 * what changing the count means in every SmartArt tool: the figure is
	 * laid out again.
	 *
	 * The stages are ordinary cells on purpose. They can be moved, resized,
	 * recoloured and deleted one at a time, and nothing here runs for any of
	 * that. Only the container's own style, and the set of its children,
	 * reach this function.
	 */
	function reflowLoop(graph, parent, forceN)
	{
		var model = graph.getModel();
		var kind = loopKind(graph, parent);
		var geo = model.getGeometry(parent);

		if (geo == null)
		{
			return;
		}

		var kids = loopChildren(graph, parent, kind.childShape);
		// forceN wins over the style, so a reflow triggered inside the same
		// model edit that set the count is not tripped by a stale style cache.
		var n = (forceN != null) ? forceN : kind.n;

		while (kids.length > n)
		{
			model.remove(kids.pop());
		}

		var half = Math.round(n / 2);

		while (kids.length < n)
		{
			var k = kids.length;
			var colour = kind.isRing ? STAGE_WHEEL[k % STAGE_WHEEL.length] :
				((k < half) ? mxUtils.getValue(kind.style, mxConstants.STYLE_FILLCOLOR, '#16324F') :
					mxUtils.getValue(kind.style, 'fillColor2', '#22C55E'));
			var cell = new mxCell(mxResources.get('step') + ' ' + (k + 1),
				new mxGeometry(0, 0, geo.width, geo.height),
				'shape=' + kind.childShape + ';noLabel=1;sketch=0;html=1;pointerEvents=1;' +
				'strokeColor=#FFFFFF;strokeWidth=3;fontColor=#FFFFFF;fontSize=15;' +
				'fontStyle=1;fillColor=' + colour + ';');
			cell.vertex = true;
			model.add(parent, cell);
			kids.push(cell);
		}

		for (var k = 0; k < kids.length; k++)
		{
			var ch = kids[k];
			var st = stageStyle(kind, model.getStyle(ch) || '', k, n);
			var box = stageBox(kind, st, k, n, geo);
			st = mxUtils.setStyle(st, 'segBox', box.frac.map(function(v)
			{
				return Math.round(v * 10000) / 10000;
			}).join(','));

			if (st != model.getStyle(ch))
			{
				model.setStyle(ch, st);
			}

			var cg = model.getGeometry(ch);

			if (cg == null || Math.abs(cg.x - box.rect.x) > 0.01 ||
				Math.abs(cg.y - box.rect.y) > 0.01 ||
				Math.abs(cg.width - box.rect.width) > 0.01 ||
				Math.abs(cg.height - box.rect.height) > 0.01)
			{
				model.setGeometry(ch, box.rect);
			}
		}
	};

	/**
	 * A container parameter other than the count changed: band width, ring
	 * width, chevron depth, start angle. Hands the new values to the children
	 * and leaves where they are alone.
	 */
	function propagateLoop(graph, parent)
	{
		var model = graph.getModel();
		var kind = loopKind(graph, parent);
		var kids = loopChildren(graph, parent, kind.childShape);

		for (var k = 0; k < kids.length; k++)
		{
			var st = stageStyle(kind, model.getStyle(kids[k]) || '', k, kids.length);
			var f = kind.isRing ? arcChevronFraction(styleMap(st)) :
				loopSegmentFraction(styleMap(st), k);
			st = mxUtils.setStyle(st, 'segBox', f.map(function(v)
			{
				return Math.round(v * 10000) / 10000;
			}).join(','));

			if (st != model.getStyle(kids[k]))
			{
				model.setStyle(kids[k], st);
			}
		}
	};

	/**
	 * Gives a figure its stage boxes once, out of the paint cycle.
	 *
	 * A palette preset builds its stages before the group is in the model, so
	 * no child change is ever reported for them and the listener below never
	 * sees them. The same is true of a diagram saved before stages had their
	 * own boxes. Either way the first paint notices a stage without a segBox
	 * and schedules a single reflow, which is a model edit and so must not
	 * run inside paint.
	 */
	function scheduleNormalise(shape)
	{
		if (shape.state == null || shape.__oliabakNormalised)
		{
			return;
		}

		var graph = shape.state.view.graph;
		var cell = shape.state.cell;
		var model = graph.getModel();
		var needs = false;

		for (var i = 0; i < model.getChildCount(cell); i++)
		{
			var st = graph.getCurrentCellStyle(model.getChildAt(cell, i));

			if (st != null && st['segBox'] == null &&
				(st[mxConstants.STYLE_SHAPE] == 'mxgraph.oliabak.loopSegment' ||
				st[mxConstants.STYLE_SHAPE] == 'mxgraph.oliabak.arcChevron'))
			{
				needs = true;
				break;
			}
		}

		shape.__oliabakNormalised = true;

		if (!needs)
		{
			return;
		}

		window.setTimeout(function()
		{
			if (!model.contains(cell))
			{
				return;
			}

			model.beginUpdate();

			try
			{
				reflowLoop(graph, cell, loopKind(graph, cell).n);
			}
			finally
			{
				model.endUpdate();
			}
		}, 0);
	};

	/**
	 * Installed on first paint of any loop container, because shape code may
	 * load after the editor exists. Two triggers only:
	 *
	 *   - the container's own style changed: a count change reflows, any
	 *     other parameter just propagates;
	 *   - a stage was added or removed under it: the Stages field is set to
	 *     the new count, and the figure reflows.
	 *
	 * Moving, resizing, recolouring or relabelling a single stage is none of
	 * this function's business and never reaches it. Re-entrancy is guarded:
	 * the sync itself is a model edit.
	 */
	function installLoopSync(shape)
	{
		if (shape.state == null)
		{
			return;
		}

		var graph = shape.state.view.graph;

		if (graph == null || graph.__oliabakLoopSync || typeof mxStyleChange === 'undefined')
		{
			return;
		}

		graph.__oliabakLoopSync = true;
		var syncing = false;

		graph.getModel().addListener(mxEvent.CHANGE, function(sender, evt)
		{
			if (syncing)
			{
				return;
			}

			var edit = evt.getProperty('edit');
			var changes = (edit != null) ? edit.changes : null;

			if (changes == null)
			{
				return;
			}

			var model = graph.getModel();
			var work = {};

			function note(cell, mode)
			{
				if (cell != null && model.contains(cell) && isLoopCell(graph, cell))
				{
					work[cell.id] = {cell: cell, mode: (work[cell.id] != null &&
						work[cell.id].mode == 'reflow') ? 'reflow' : mode};
				}
			};

			for (var i = 0; i < changes.length; i++)
			{
				var ch = changes[i];

				if (ch instanceof mxStyleChange)
				{
					// The container itself. A different stage count reflows;
					// anything else on it only propagates.
					if (isLoopCell(graph, ch.cell))
					{
						note(ch.cell, 'propagate');
					}
				}
				else if (ch instanceof mxChildChange)
				{
					// A stage came or went. The container that lost or gained it
					// is told to recount.
					note(ch.parent, 'count');
					note(ch.previous, 'count');
				}
			}

			var ids = Object.keys(work);

			if (ids.length == 0)
			{
				return;
			}

			syncing = true;
			model.beginUpdate();

			try
			{
				for (var i = 0; i < ids.length; i++)
				{
					var item = work[ids[i]];
					var kind = loopKind(graph, item.cell);
					var count = loopChildren(graph, item.cell, kind.childShape).length;

					if (item.mode == 'count')
					{
						// Keep the Stages field truthful after a manual delete or
						// paste, then lay the figure out for that exact count.
						var floor = kind.isRing ? 3 : 6;
						var n = Math.max(floor, Math.min(24, count));
						var st = mxUtils.setStyle(model.getStyle(item.cell) || '', 'stages', n);

						if (st != model.getStyle(item.cell))
						{
							model.setStyle(item.cell, st);
						}

						reflowLoop(graph, item.cell, n);
					}
					else if (count != kind.n)
					{
						reflowLoop(graph, item.cell, kind.n);
					}
					else
					{
						propagateLoop(graph, item.cell);
					}
				}
			}
			finally
			{
				model.endUpdate();
				syncing = false;
			}
		});
	};

	// ---------------------------------------------------------------------
	// Curved block arrow
	// ---------------------------------------------------------------------

	/**
	 * A block arrow bent along an ellipse that fills the shape's bounds: the
	 * wide, shaded arrows textbooks draw for a label push, swap or pop.
	 *
	 * The stock libraries have such arrows only as fixed drawings (the
	 * Jump-in, Circular and U-turn stencils), so the sweep, the band and the
	 * head cannot be changed, and those three are exactly what differ from
	 * one figure to the next. Here every one is a style key with a handle:
	 *
	 *   startAngle   where the tail sits on the ellipse, in degrees, screen
	 *                sense (0 east, 90 south, 180 west, 270 north)
	 *   sweep        how far the arrow runs, in degrees; positive clockwise,
	 *                negative counter-clockwise
	 *   arrowWidth   the band's thickness, percent of the box's shorter side
	 *   headWidth    the arrowhead's full width, percent of the band's
	 *   headLength   the arrowhead's length, percent of the band's width
	 *   tailSkew     degrees the outer edge's start is moved past the inner
	 *                edge's, which cuts the tail on a slant
	 *   fold         percent of the sweep at which the ribbon turns over;
	 *                0 leaves one surface
	 *   foldSpan     how much of the sweep the ribbon takes to turn, percent
	 *                of the sweep
	 *   fillColor2   the back of the ribbon, shown before the turn
	 *
	 * The band is a share of the box rather than a pixel count, so the arrow
	 * keeps its proportions when it is resized, the way a stencil would; the
	 * head is a share of the band, so it stays an arrowhead at any weight
	 * instead of swallowing the curve when the band is made thin.
	 *
	 * A ribbon that turns over is seen edge-on at the turn, so it has no
	 * width there. The fold is that pinch and nothing else: the two legs
	 * narrow into a line, or a point when the pinch is closed, and open out
	 * again beyond it, one showing the ribbon's back and the other its
	 * front. Nothing is drawn across the join, because there is no
	 * thickness there to draw.
	 *
	 * Both edges stay true offsets of the arc for their whole length. Only
	 * the last stretch of each inner edge turns into the point, tangent to
	 * the outer edge there, so the eye still follows one clean curve into
	 * the fold. Narrowing the band into the point instead bends its inner
	 * edge the whole way along, and the arrow looks wavy rather than curved.
	 */
	function mxShapeOliabakArcArrow(bounds, fill, stroke, strokewidth)
	{
		mxShape.call(this);
		this.bounds = bounds;
		this.fill = fill;
		this.stroke = stroke;
		this.strokewidth = (strokewidth != null) ? strokewidth : 1;
	};

	mxUtils.extend(mxShapeOliabakArcArrow, mxShape);

	mxShapeOliabakArcArrow.prototype.startAngle = 180;
	mxShapeOliabakArcArrow.prototype.sweep = 180;
	mxShapeOliabakArcArrow.prototype.arrowWidth = 18;
	mxShapeOliabakArcArrow.prototype.headWidth = 180;
	mxShapeOliabakArcArrow.prototype.headLength = 128;
	mxShapeOliabakArcArrow.prototype.tailSkew = 0;
	mxShapeOliabakArcArrow.prototype.fold = 40;
	mxShapeOliabakArcArrow.prototype.foldSpan = 22;

	mxShapeOliabakArcArrow.prototype.customProperties = [
		{name: 'startAngle', dispName: 'Tail Angle', type: 'float', min: 0,
			max: 360, defVal: 180},
		{name: 'sweep', dispName: 'Sweep', type: 'float', min: -350, max: 350,
			defVal: 180},
		{name: 'arrowWidth', dispName: 'Band Width %', type: 'float', min: 2,
			max: 80, defVal: 18},
		{name: 'headWidth', dispName: 'Arrowhead Width %', type: 'float', min: 105,
			max: 400, defVal: 180},
		{name: 'headLength', dispName: 'Arrowhead Length %', type: 'float', min: 20,
			max: 400, defVal: 128},
		{name: 'tailSkew', dispName: 'Tail Skew', type: 'float', min: -60,
			max: 60, defVal: 0},
		{name: 'fold', dispName: 'Fold %', type: 'float', min: 0, max: 90,
			defVal: 40},
		{name: 'foldSpan', dispName: 'Fold Span %', type: 'float', min: 1,
			max: 50, defVal: 22},
		{name: 'fillColor2', dispName: 'Underside Color', type: 'color',
			defVal: '#8C8C8C'}
	];

	/**
	 * Everything the painter and the handles need, from the style and the
	 * box. Angles come back in radians. The outer ellipse is inset by what
	 * the head sticks out past the band, so the whole arrow stays inside
	 * the box. Null when the box is too small to hold anything.
	 */
	mxShapeOliabakArcArrow.prototype.getArcArrowGeometry = function(style, x, y, w, h)
	{
		var num = function(key, def)
		{
			var v = parseFloat(mxUtils.getValue(style, key, def));

			return isNaN(v) ? def : v;
		};

		var a0 = num('startAngle', this.startAngle) * Math.PI / 180;
		var sweepDeg = num('sweep', this.sweep);

		if (Math.abs(sweepDeg) < 10)
		{
			sweepDeg = (sweepDeg < 0) ? -10 : 10;
		}

		var sw = Math.max(-350, Math.min(350, sweepDeg)) * Math.PI / 180;
		var s = (sw < 0) ? -1 : 1;
		// The unit every size is given in.
		var u = Math.min(w, h) / 100;
		var t = Math.max(1, num('arrowWidth', this.arrowWidth) * u);
		// The head is measured against the band, so it stays an arrowhead
		// whatever the band's weight.
		var hw = t * Math.max(1.05, num('headWidth', this.headWidth) / 100);
		var inset = (hw - t) / 2;
		var rx = w / 2 - inset;
		var ry = h / 2 - inset;

		if (rx < 4 || ry < 4)
		{
			return null;
		}

		t = Math.min(t, Math.min(rx, ry) - 1);
		var rmx = rx - t / 2;
		var rmy = ry - t / 2;
		var rm = (rmx + rmy) / 2;
		// The head's length as an angle on the middle ellipse, kept short of
		// the whole sweep so a band always remains.
		var hl = t * Math.max(0.2, num('headLength', this.headLength) / 100);
		var ha = Math.min(Math.abs(sw) * 0.9, hl / rm);
		var skew = Math.max(-60, Math.min(60, num('tailSkew', this.tailSkew))) *
			Math.PI / 180;
		var ab = a0 + sw - s * ha;
		// Where the ribbon turns over, as a fraction of the sweep.
		var foldFrac = Math.max(0, Math.min(90, num('fold', this.fold))) / 100;
		var af = a0 + sw * foldFrac;
		// How much of the sweep the turn takes, kept inside the band so the
		// taper never runs past the tail or into the arrowhead.
		var span = Math.abs(sw) * Math.max(1, Math.min(50,
			num('foldSpan', this.foldSpan))) / 100;
		var room = Math.abs(ab - a0);
		span = Math.min(span, room / 2);
		af = a0 + s * Math.max(span, Math.min(room - span, Math.abs(af - a0)));

		return {cx: x + w / 2, cy: y + h / 2, rx: rx, ry: ry, t: t, hw: hw, u: u,
			rmx: rmx, rmy: rmy, rm: rm, a0: a0, sw: sw, s: s, ha: ha,
			skew: skew, ab: ab, ae: a0 + sw, hl: ha * rm,
			bandPct: num('arrowWidth', this.arrowWidth),
			folded: foldFrac > 0, af: af, span: span,
			// A point of the centre ellipse.
			mid: function(a)
			{
				return new mxPoint(this.cx + this.rmx * Math.cos(a),
					this.cy + this.rmy * Math.sin(a));
			},
			// The outward unit normal of the centre ellipse there. On a
			// flattened ellipse this is not the line to the centre, and
			// using it is what keeps the band the same width all the way
			// round and the head square to the curve.
			normal: function(a)
			{
				var nx = Math.cos(a) / this.rmx;
				var ny = Math.sin(a) / this.rmy;
				var len = Math.sqrt(nx * nx + ny * ny);

				return new mxPoint(nx / len, ny / len);
			},
			// The forward unit tangent of the centre ellipse there.
			tangent: function(a)
			{
				var tx = -this.rmx * Math.sin(a) * this.s;
				var ty = this.rmy * Math.cos(a) * this.s;
				var len = Math.sqrt(tx * tx + ty * ty);

				return new mxPoint(tx / len, ty / len);
			},
			// A point d outward (negative: inward) of the centre ellipse.
			edge: function(a, d)
			{
				var m = this.mid(a);
				var n = this.normal(a);

				return new mxPoint(m.x + n.x * d, m.y + n.y * d);
			}};
	};

	mxShapeOliabakArcArrow.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		var g = this.getArcArrowGeometry(this.style, 0, 0, w, h);

		if (g == null)
		{
			return;
		}

		c.translate(x, y);

		var aOut0 = g.a0 + g.s * g.skew;

		if (!g.folded)
		{
			this.paintPlain(c, g, aOut0);

			return;
		}

		// Both legs come to the same point on the outer edge. Before it the
		// ribbon shows its back, after it its front, and nothing is drawn
		// across the join.
		var pivot = g.edge(g.af, g.t / 2);

		c.setFillColor(mxUtils.getValue(this.style, 'fillColor2', '#8C8C8C'));
		this.paintTailLeg(c, g, aOut0, pivot);

		c.setFillColor(this.fill);
		this.paintHeadLeg(c, g, pivot);
	};

	/**
	 * How many steps to walk an angular span with, so that each is about a
	 * pixel of arc. Stepping by angle instead shows as flats on a large
	 * arrow, where a few degrees is ten pixels or more.
	 */
	mxShapeOliabakArcArrow.prototype.steps = function(g, span)
	{
		return Math.max(6, Math.min(720, Math.ceil(Math.abs(span) * g.rm)));
	};

	/**
	 * Walks one edge of the band, at offset d from the centre line, from a0
	 * to a1, emitting line segments. The first point is emitted only when
	 * asked for, so an edge can continue a path already under way.
	 */
	mxShapeOliabakArcArrow.prototype.walk = function(c, g, a0, a1, d, move)
	{
		var n = this.steps(g, a1 - a0);
		var p = g.edge(a0, d);
		var i;

		if (move)
		{
			c.moveTo(p.x, p.y);
		}

		for (i = 1; i <= n; i++)
		{
			p = g.edge(a0 + (a1 - a0) * i / n, d);
			c.lineTo(p.x, p.y);
		}
	};

	/**
	 * The blend from the fold's point into the band's inner edge.
	 *
	 * This is what makes the fold read. The inner edge is a true offset of
	 * the arc for most of the leg, so the band holds its width, and turns
	 * into the point over the last stretch, tangent to the outer edge when
	 * it arrives, so the eye follows one clean line into the fold.
	 *
	 * `from` and `to` are the angles of the two ends, and the path is
	 * already standing on the first of them.
	 */
	mxShapeOliabakArcArrow.prototype.blend = function(c, g, from, fromPt, to, toPt)
	{
		// The direction of travel at each end: along the edge, signed by
		// which way round the path is going.
		var w = (to > from) ? 1 : -1;
		var d1 = g.tangent(from);
		var d2 = g.tangent(to);
		var e1x = d1.x * w * g.s, e1y = d1.y * w * g.s;
		var e2x = d2.x * w * g.s, e2y = d2.y * w * g.s;
		// Where the two tangent lines meet. A quadratic through that point
		// is tangent to both edges and cannot overshoot or double back,
		// which a cubic with handles of its own does as soon as the leg is
		// long or the band thick.
		var cross = e1x * e2y - e1y * e2x;
		var dx = toPt.x - fromPt.x;
		var dy = toPt.y - fromPt.y;

		if (Math.abs(cross) > 1e-6)
		{
			var k = (dx * e2y - dy * e2x) / cross;
			var span = Math.sqrt(dx * dx + dy * dy);

			// Only when the meeting point lies ahead and close enough to be
			// a corner of this join rather than a spike far off the shape.
			if (k > 0 && k < span * 4)
			{
				c.quadTo(fromPt.x + e1x * k, fromPt.y + e1y * k,
					toPt.x, toPt.y);

				return;
			}
		}

		c.lineTo(toPt.x, toPt.y);
	};

	/**
	 * The leg before the fold: the tail's band, running out to the point.
	 */
	mxShapeOliabakArcArrow.prototype.paintTailLeg = function(c, g, aOut0, pivot)
	{
		var half = g.t / 2;
		var aq = g.af - g.s * g.span;
		var q = g.edge(aq, -half);

		c.begin();
		this.walk(c, g, aOut0, g.af, half, true);
		this.blend(c, g, g.af, pivot, aq, q);
		this.walk(c, g, aq, g.a0, -half, false);
		c.close();
		c.fillAndStroke();
	};

	/**
	 * The leg after the fold: the point, the band, and the arrowhead.
	 */
	mxShapeOliabakArcArrow.prototype.paintHeadLeg = function(c, g, pivot)
	{
		var half = g.t / 2;
		var aq = g.af + g.s * g.span;
		var q = g.edge(aq, -half);

		c.begin();
		c.moveTo(pivot.x, pivot.y);
		this.walk(c, g, g.af, g.ab, half, false);
		this.paintHead(c, g);
		this.walk(c, g, g.ab, aq, -half, false);
		this.blend(c, g, aq, q, g.af, pivot);
		c.close();
		c.fillAndStroke();
	};

	/**
	 * The plain band, tail to arrowhead, when the ribbon does not turn over.
	 */
	mxShapeOliabakArcArrow.prototype.paintPlain = function(c, g, aOut0)
	{
		var half = g.t / 2;

		c.begin();
		this.walk(c, g, aOut0, g.ab, half, true);
		this.paintHead(c, g);
		this.walk(c, g, g.ab, g.a0, -half, false);
		c.close();
		c.fillAndStroke();
	};

	/**
	 * The arrowhead, on the band's end. Its tip sits straight ahead of its
	 * base rather than further along the ellipse; on a flattened one the two
	 * are not the same direction and following the curve shears the head.
	 */
	mxShapeOliabakArcArrow.prototype.paintHead = function(c, g)
	{
		var m = g.mid(g.ab);
		var d = g.tangent(g.ab);
		var p = g.edge(g.ab, g.hw / 2);

		c.lineTo(p.x, p.y);
		c.lineTo(m.x + d.x * g.hl, m.y + d.y * g.hl);
		p = g.edge(g.ab, -g.hw / 2);
		c.lineTo(p.x, p.y);
	};

	/**
	 * The places an arrow is actually joined to: the tail, both of its
	 * corners, the middle of each edge of the band, the two barbs of the head
	 * and its point. Built from the same geometry the painter walks, so they
	 * follow every one of the arrow's handles.
	 */
	mxShapeOliabakArcArrow.prototype.getConstraints = function(style, w, h)
	{
		var g = this.getArcArrowGeometry(style, 0, 0, w, h);

		if (g == null)
		{
			return [];
		}

		var am = (g.a0 + g.ab) / 2;
		var m = g.mid(g.ab);
		var d = g.tangent(g.ab);
		var pts = [g.mid(g.a0),
			g.edge(g.a0 + g.s * g.skew, g.t / 2), g.edge(g.a0, -g.t / 2),
			g.edge(am, g.t / 2), g.edge(am, -g.t / 2),
			g.edge(g.ab, g.hw / 2), g.edge(g.ab, -g.hw / 2),
			new mxPoint(m.x + d.x * g.hl, m.y + d.y * g.hl)];
		var out = [];

		for (var i = 0; i < pts.length; i++)
		{
			out.push(cp(pts[i].x / w, pts[i].y / h));
		}

		return out;
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.arcArrow', mxShapeOliabakArcArrow);

	// ---------------------------------------------------------------------
	// Folded ribbon arrow
	// ---------------------------------------------------------------------

	/**
	 * Two cubic surfaces meet at the fold. Their silhouettes are designed
	 * independently so the tail curls upward and the front opens into a
	 * broad arrowhead, as a ribbon viewed in perspective does. Keeping this
	 * separate from arcArrow preserves the geometry of saved block arrows.
	 * All coordinates are local fractions; resizing, rotation and flipping
	 * use the normal shape transforms and the same paths reach SVG export.
	 */
	function mxShapeOliabakRibbonArrow(bounds, fill, stroke, strokewidth)
	{
		mxShape.call(this);
		this.bounds = bounds;
		this.fill = fill;
		this.stroke = stroke;
		this.strokewidth = (strokewidth != null) ? strokewidth : 1;
	};

	mxUtils.extend(mxShapeOliabakRibbonArrow, mxShape);

	mxShapeOliabakRibbonArrow.prototype.customProperties = [
		{name: 'ribbonTailWidth', dispName: 'Tail Width %', type: 'float',
			min: 10, max: 30, defVal: 21},
		{name: 'ribbonHeadSize', dispName: 'Arrowhead Size %', type: 'float',
			min: 70, max: 115, defVal: 100},
		{name: 'fillColor2', dispName: 'Underside Color', type: 'color',
			defVal: '#BFBFBF'}
	];

	mxShapeOliabakRibbonArrow.prototype.getRibbonGeometry = function(style)
	{
		function bounded(key, fallback, min, max)
		{
			var value = parseFloat(mxUtils.getValue(style, key, fallback));

			return isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
		}

		var tail = bounded('ribbonTailWidth', 21, 10, 30) / 100;
		var head = bounded('ribbonHeadSize', 100, 70, 115) / 100;
		function headPoint(x, y)
		{
			return new mxPoint(1 + (x - 1) * head, 0.07 + (y - 0.07) * head);
		}

		return {
			fold: new mxPoint(0.235, 0.158),
			tail: new mxPoint(0.10, 1),
			tailInner: new mxPoint(0.10 + tail, 1 - tail * 0.586),
			upper: headPoint(0.886, 0.187),
			tip: new mxPoint(1, 0.07),
			corner: headPoint(0.93, 0.40),
			barb: headPoint(0.58, 0.41),
			lower: headPoint(0.695, 0.333)
		};
	};

	mxShapeOliabakRibbonArrow.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		var g = this.getRibbonGeometry(this.style);
		c.translate(x, y);
		c.setLineJoin('round');

		// The underside has its own flat fill. Save/restore also preserves
		// the front gradient when one is chosen in the Format panel.
		c.save();
		c.setFillColor(mxUtils.getValue(this.style, 'fillColor2', '#BFBFBF'));
		c.begin();
		c.moveTo(g.tail.x * w, g.tail.y * h);
		c.curveTo(-0.07 * w, 0.56 * h, -0.02 * w, 0.25 * h,
			g.fold.x * w, g.fold.y * h);
		c.curveTo(0.167 * w, 0.32 * h, (g.tailInner.x - 0.093) * w,
			(g.tailInner.y - 0.227) * h, g.tailInner.x * w, g.tailInner.y * h);
		c.close();
		c.fillAndStroke();
		c.restore();

		c.begin();
		c.moveTo(g.fold.x * w, g.fold.y * h);
		c.curveTo(0.29 * w, 0.093 * h, 0.379 * w, 0.012 * h,
			0.435 * w, 0.005 * h);
		c.curveTo(0.60 * w, -0.018 * h, (g.upper.x - 0.116) * w,
			(g.upper.y - 0.113) * h, g.upper.x * w, g.upper.y * h);
		c.lineTo(g.tip.x * w, g.tip.y * h);
		c.lineTo(g.corner.x * w, g.corner.y * h);
		c.lineTo(g.barb.x * w, g.barb.y * h);
		c.lineTo(g.lower.x * w, g.lower.y * h);
		c.curveTo((g.lower.x - 0.145) * w, (g.lower.y - 0.133) * h,
			0.40 * w, 0.105 * h, g.fold.x * w, g.fold.y * h);
		c.close();
		c.fillAndStroke();
	};

	mxShapeOliabakRibbonArrow.prototype.getConstraints = function(style, w, h)
	{
		var g = this.getRibbonGeometry(style);
		var points = [g.tail, g.tailInner, g.fold, g.upper, g.tip, g.corner,
			g.barb, g.lower, new mxPoint((g.tail.x + g.tailInner.x) / 2,
				(g.tail.y + g.tailInner.y) / 2)];

		return points.map(function(p) { return cp(p.x, p.y); });
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.ribbonArrow', mxShapeOliabakRibbonArrow);

	// ---------------------------------------------------------------------
	// Parametric devices
	// ---------------------------------------------------------------------

	/**
	 * The classic router, drawn rather than stencilled.
	 *
	 * The Cisco stencil is a fixed set of paths, so its top face keeps a fixed
	 * proportion however the shape is resized: stretch it upwards and the
	 * cylinder turns into a capsule. This draws the same icon from parameters
	 * instead, so the top face has the depth handle a cylinder has.
	 *
	 * 'size' follows draw.io's own cylinder convention exactly: the ellipse
	 * radius in pixels, clamped to half the height, with the handle on the
	 * left edge at y + size. Anyone who has dragged a cylinder already knows
	 * how this behaves.
	 *
	 * The four arrows are the stencil's own polygons, normalised to the lid
	 * ellipse, so they are the icon everyone recognises and they foreshorten
	 * with the top face instead of floating over it.
	 */
	function mxShapeOliabakRouter(bounds, fill, stroke, strokewidth)
	{
		mxShape.call(this);
		this.bounds = bounds;
		this.fill = fill;
		this.stroke = stroke;
		this.strokewidth = (strokewidth != null) ? strokewidth : 1;
	};

	mxUtils.extend(mxShapeOliabakRouter, mxShape);

	mxShapeOliabakRouter.prototype.size = 15;

	mxShapeOliabakRouter.prototype.customProperties = [
		{name: 'size', dispName: 'Top Depth', type: 'float', min: 0, defVal: 15},
		{name: 'strokeColor2', dispName: 'Marking Color', type: 'color',
			defVal: '#CC0000'}
	];

	// The stencil's four arrow polygons, as (u, v) on the lid ellipse where
	// the ellipse is the unit circle. Regenerated from
	// stencils/cisco/routers.xml, shape "Router".
	var ROUTER_ARROWS = [
		[[-0.2297,-0.3792],[-0.1486,-0.0688],[-0.4596,0.104],[-0.3919,-0.0347],
			[-0.865,-0.2416],[-0.7434,-0.4827],[-0.284,-0.2757]],
		[[0.2163,0.3792],[0.1486,0.0688],[0.4324,-0.1029],[0.3919,0.0347],
			[0.8512,0.2416],[0.7434,0.4485],[0.2702,0.2416]],
		[[0.0541,-0.552],[0.3647,-0.7589],[0.3785,-0.4485],[0.2974,-0.4827],
			[0.1486,-0.1381],[-0.0002,-0.2064],[0.1486,-0.5168]],
		[[-0.0813,0.6896],[-0.3785,0.8282],[-0.3919,0.4485],[-0.2974,0.5178],
			[-0.1352,0.1381],[0.0136,0.2074],[-0.1624,0.6213]]
	];

	mxShapeOliabakRouter.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return;
		}

		var size = Math.max(0, Math.min(h * 0.5, parseFloat(
			mxUtils.getValue(this.style, 'size', this.size))));

		c.translate(x, y);

		if (size <= 0)
		{
			c.rect(0, 0, w, h);
			c.fillAndStroke();

			return;
		}

		// Body: the lid's front half, down the sides, round the base.
		c.begin();
		c.moveTo(0, size);
		c.arcTo(w * 0.5, size, 0, 0, 1, w * 0.5, 0);
		c.arcTo(w * 0.5, size, 0, 0, 1, w, size);
		c.lineTo(w, h - size);
		c.arcTo(w * 0.5, size, 0, 0, 1, w * 0.5, h);
		c.arcTo(w * 0.5, size, 0, 0, 1, 0, h - size);
		c.close();
		c.fillAndStroke();

		c.setShadow(false);

		// The body colour as the canvas resolved it, for a badge that punches
		// a hole back through its own marking.
		var body = c.state.fillColor;

		// The lid, filled so the arrows sit on a face rather than on the body.
		c.begin();
		c.moveTo(0, size);
		c.arcTo(w * 0.5, size, 0, 0, 1, w * 0.5, 0);
		c.arcTo(w * 0.5, size, 0, 0, 1, w, size);
		c.arcTo(w * 0.5, size, 0, 0, 1, w * 0.5, 2 * size);
		c.arcTo(w * 0.5, size, 0, 0, 1, 0, size);
		c.close();
		c.fillAndStroke();

		this.paintMarkings(c, w * 0.5, size, w * 0.5, size);
		this.paintBadge(c, w, h, size, body);
	};

	/**
	 * The arrows, mapped from the unit circle onto the lid ellipse.
	 */
	mxShapeOliabakRouter.prototype.paintMarkings = function(c, cx, cy, rx, ry)
	{
		// Filled, not stroked. The stencil does the same: these arrows are
		// only a few pixels thick once foreshortened, and any outline heavy
		// enough to see swamps the shape it is outlining.
		c.setFillColor(mxUtils.getValue(this.style, 'strokeColor2', '#CC0000'));

		for (var i = 0; i < ROUTER_ARROWS.length; i++)
		{
			var poly = ROUTER_ARROWS[i];
			c.begin();
			c.moveTo(cx + poly[0][0] * rx, cy + poly[0][1] * ry);

			for (var k = 1; k < poly.length; k++)
			{
				c.lineTo(cx + poly[k][0] * rx, cy + poly[k][1] * ry);
			}

			c.close();
			c.fill();
		}
	};

	/**
	 * Hook for a variant's badge on the front face. The plain router has none.
	 */
	mxShapeOliabakRouter.prototype.paintBadge = function(c, w, h, size, body)
	{
	};

	/**
	 * The drum's own points: the top of the lid, the front of the lid, the
	 * bottom of the base, and the two seams and the waist on each side. They
	 * are read from 'size', so they stay on the drum when the top face is made
	 * deeper, which points on the cell's box would not. The MPLS router
	 * inherits them; its tag sits on the front face and changes no outline.
	 */
	mxShapeOliabakRouter.prototype.getConstraints = function(style, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return [];
		}

		var size = Math.max(0, Math.min(h * 0.5, parseFloat(
			mxUtils.getValue(style, 'size', this.size))));

		if (!(size > 0))
		{
			// Depth zero draws a plain rectangle.
			return boxConstraints();
		}

		var s = size / h;

		return [cp(0.5, 0), cp(0.5, 2 * s), cp(0.5, 1),
			cp(0, s), cp(1, s), cp(0, 0.5), cp(1, 0.5),
			cp(0, 1 - s), cp(1, 1 - s)];
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.router', mxShapeOliabakRouter);

	/**
	 * The MPLS router: the router above with a label on its front face.
	 *
	 * No icon set has a label switch router. Cisco's own MPLS material draws
	 * P and PE routers with the plain router and writes the role beside it,
	 * and the two "tag" icons in stencils/cisco/routers.xml (the ATM Tag
	 * Switch Router and the Gigabit Switch ATM Tag Router) are Tag Switching
	 * era ATM devices carrying the ATM cross, so they read as ATM. This
	 * follows the set's own grammar instead. A variant is the router with a
	 * badge on its front face, where the Service Router and the ATM Router
	 * carry theirs, and the badge here is a luggage tag: the label that MPLS
	 * switches on. Same depth handle and colours as the router.
	 *
	 * The tag has a width and a height of its own, 'tagWidth' as a share of
	 * the shape's width and 'tagHeight' as a share of the front face, each
	 * with a handle, because the role written on it (P, PE, LSR) needs room
	 * and a fixed proportion gave none. 'tagText' writes that role on the
	 * tag in the body colour, like the eyelet, at a size that fits.
	 */
	function mxShapeOliabakMplsRouter(bounds, fill, stroke, strokewidth)
	{
		mxShapeOliabakRouter.call(this, bounds, fill, stroke, strokewidth);
	};

	mxUtils.extend(mxShapeOliabakMplsRouter, mxShapeOliabakRouter);

	mxShapeOliabakMplsRouter.prototype.tagWidth = 0.6;
	mxShapeOliabakMplsRouter.prototype.tagHeight = 0.62;

	mxShapeOliabakMplsRouter.prototype.customProperties =
		mxShapeOliabakRouter.prototype.customProperties.concat([
		{name: 'tagWidth', dispName: 'Tag Width', type: 'float', min: 0.2,
			max: 0.95, defVal: 0.6},
		{name: 'tagHeight', dispName: 'Tag Height', type: 'float', min: 0.25,
			max: 0.95, defVal: 0.62},
		{name: 'tagText', dispName: 'Tag Text', type: 'string', defVal: ''}
	]);

	/**
	 * Where the tag sits, shared by the painter and the handles. The front
	 * face is measured at its tallest, the middle column from the lid's
	 * front edge to the base's, and the tag is centred on it. The point is
	 * half the tag's height long, so it meets the body at 45 degrees, and
	 * never more than half the width, so a tall narrow tag keeps a body.
	 */
	mxShapeOliabakMplsRouter.prototype.getTagGeometry = function(style, w, h)
	{
		var size = Math.max(0, Math.min(h * 0.5, parseFloat(
			mxUtils.getValue(style, 'size', mxShapeOliabakRouter.prototype.size))));
		var face = h - 2 * size;
		var th = face * Math.max(0.25, Math.min(0.95, parseFloat(
			mxUtils.getValue(style, 'tagHeight', this.tagHeight))));
		var tw = w * Math.max(0.2, Math.min(0.95, parseFloat(
			mxUtils.getValue(style, 'tagWidth', this.tagWidth))));
		var cx = w * 0.5;
		var x0 = cx - tw * 0.5;

		return {face: face, th: th, tw: tw, cx: cx, cy: 2 * size + face * 0.5,
			x0: x0, x1: cx + tw * 0.5, nose: x0 + Math.min(th, tw) * 0.5};
	};

	/**
	 * The tag, filled like the arrows, with the eyelet and the text punched
	 * back in the body colour. The text is bold, sized to the tag's height
	 * and shrunk to fit its width, so widening the tag is what makes a long
	 * role readable rather than the text spilling over the edge.
	 */
	mxShapeOliabakMplsRouter.prototype.paintBadge = function(c, w, h, size, body)
	{
		var g = this.getTagGeometry(this.style, w, h);

		if (g.face < 4 || w < 8)
		{
			return;
		}

		var top = g.cy - g.th * 0.5;
		var bottom = g.cy + g.th * 0.5;

		c.setFillColor(mxUtils.getValue(this.style, 'strokeColor2', '#CC0000'));
		c.begin();
		c.moveTo(g.x0, g.cy);
		c.lineTo(g.nose, top);
		c.lineTo(g.x1, top);
		c.lineTo(g.x1, bottom);
		c.lineTo(g.nose, bottom);
		c.close();
		c.fill();

		var hasBody = body != null && body != mxConstants.NONE;

		if (hasBody)
		{
			var r = g.th * 0.15;
			c.setFillColor(body);
			c.ellipse(g.nose - r, g.cy - r, 2 * r, 2 * r);
			c.fill();
		}

		var text = mxUtils.getValue(this.style, 'tagText', '');

		if (text == null || String(text).length == 0)
		{
			return;
		}

		// The Format panel stores the value URI-encoded.
		try
		{
			text = decodeURIComponent(String(text));
		}
		catch (e)
		{
			text = String(text);
		}

		// Between the eyelet and the right edge, with a margin each side.
		var left = g.nose + g.th * 0.3;
		var right = g.x1 - g.th * 0.2;
		var room = right - left;

		if (room < 2)
		{
			return;
		}

		// Bold capitals run about 0.62 em per character.
		var fs = Math.min(g.th * 0.72, room / (0.62 * text.length));

		if (fs < 3)
		{
			return;
		}

		c.setFontColor(hasBody ? body : (this.stroke != null ? this.stroke : '#FFFFFF'));
		c.setFontSize(fs);
		c.setFontStyle(mxConstants.FONT_BOLD);
		c.setFontFamily(mxUtils.getValue(this.style, 'fontFamily',
			mxConstants.DEFAULT_FONTFAMILY));
		c.text((left + right) * 0.5, g.cy, 0, 0, text, mxConstants.ALIGN_CENTER,
			mxConstants.ALIGN_MIDDLE, 0, null, 0, 0, 0);
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.mplsRouter', mxShapeOliabakMplsRouter);

	/**
	 * The classic switch: an isometric box with four arrows on its top face.
	 *
	 * Same problem as the router. The stencil's depth is baked into its paths,
	 * so resizing skews the box. Here 'size' is the isometric depth in pixels
	 * and it gets a handle, so the box keeps its shape at any width or height.
	 *
	 * The arrows are the stencil's own polygons expressed in the top face's
	 * own two axes, so they shear with the face rather than sliding across it.
	 */
	function mxShapeOliabakSwitch(bounds, fill, stroke, strokewidth)
	{
		mxShape.call(this);
		this.bounds = bounds;
		this.fill = fill;
		this.stroke = stroke;
		this.strokewidth = (strokewidth != null) ? strokewidth : 1;
	};

	mxUtils.extend(mxShapeOliabakSwitch, mxShape);

	mxShapeOliabakSwitch.prototype.size = 16;
	mxShapeOliabakSwitch.prototype.depth = 16;

	// An isometric box has two independent offsets, and collapsing them into
	// one made the top face and the depth impossible to set separately.
	// 'size' is how tall the top face reads, 'depth' is how far back it goes.
	mxShapeOliabakSwitch.prototype.customProperties = [
		{name: 'size', dispName: 'Top Height', type: 'float', min: 0, defVal: 16},
		{name: 'depth', dispName: 'Depth', type: 'float', min: 0, defVal: 16},
		{name: 'strokeColor2', dispName: 'Marking Color', type: 'color',
			defVal: '#CC0000'}
	];

	// Regenerated from stencils/cisco/switches.xml, "Workgroup Switch", as
	// (s, t) along the top face's front edge and depth edge.
	var SWITCH_ARROWS = [
		[[0.4838,0.2554],[0.4802,0.2126],[0.2354,0.2126],[0.2419,0.1277],
			[0.1376,0.2126],[0.2255,0.3404],[0.2321,0.2554]],
		[[0.5242,0.6386],[0.5291,0.5747],[0.2845,0.5747],[0.2823,0.5109],
			[0.178,0.5958],[0.2746,0.7024],[0.2724,0.6386]],
		[[0.474,0.3831],[0.4779,0.4253],[0.7296,0.4253],[0.7159,0.5109],
			[0.8204,0.4253],[0.7394,0.2976],[0.7257,0.3831]],
		[[0.4514,0.7663],[0.4553,0.8084],[0.7001,0.8084],[0.6933,0.894],
			[0.8066,0.7874],[0.7099,0.6807],[0.7031,0.7663]]
	];

	mxShapeOliabakSwitch.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return;
		}

		// Neither offset may eat the whole box, or a face disappears.
		var dy = Math.max(0, Math.min(h * 0.9, parseFloat(
			mxUtils.getValue(this.style, 'size', this.size))));
		var dx = Math.max(0, Math.min(w * 0.9, parseFloat(
			mxUtils.getValue(this.style, 'depth', this.depth))));

		c.translate(x, y);
		// Round joins, as the stencil sets and the spine switch uses. Each
		// face is stroked as its own closed polygon, and the right face has
		// two 45 degree corners, where a miter join spikes about two and a
		// half stroke widths past the outline.
		c.setLineJoin('round');

		if (dy <= 0 && dx <= 0)
		{
			c.rect(0, 0, w, h);
			c.fillAndStroke();

			return;
		}

		// Front face.
		c.begin();
		c.moveTo(0, dy);
		c.lineTo(w - dx, dy);
		c.lineTo(w - dx, h);
		c.lineTo(0, h);
		c.close();
		c.fillAndStroke();

		// Right face.
		c.begin();
		c.moveTo(w - dx, dy);
		c.lineTo(w, 0);
		c.lineTo(w, h - dy);
		c.lineTo(w - dx, h);
		c.close();
		c.fillAndStroke();

		// Top face, drawn last so the arrows sit on it.
		c.begin();
		c.moveTo(0, dy);
		c.lineTo(dx, 0);
		c.lineTo(w, 0);
		c.lineTo(w - dx, dy);
		c.close();
		c.fillAndStroke();

		c.setShadow(false);
		this.paintMarkings(c, w, dx, dy);
	};

	mxShapeOliabakSwitch.prototype.paintMarkings = function(c, w, dx, dy)
	{
		// The top face in its own axes: origin at the front-left corner, one
		// axis along the front edge, the other back along the depth. Because
		// the arrows are held in these axes they shear correctly however the
		// two offsets are set.
		var ox = 0, oy = dy;
		var ux = w - dx, uy = 0;
		var vx = dx, vy = -dy;

		// Filled, not stroked, as the stencil does.
		c.setFillColor(mxUtils.getValue(this.style, 'strokeColor2', '#CC0000'));

		for (var i = 0; i < SWITCH_ARROWS.length; i++)
		{
			var poly = SWITCH_ARROWS[i];
			c.begin();
			c.moveTo(ox + poly[0][0] * ux + poly[0][1] * vx,
				oy + poly[0][0] * uy + poly[0][1] * vy);

			for (var k = 1; k < poly.length; k++)
			{
				c.lineTo(ox + poly[k][0] * ux + poly[k][1] * vx,
					oy + poly[k][0] * uy + poly[k][1] * vy);
			}

			c.close();
			c.fill();
		}
	};

	/**
	 * The isometric box's own outline: its six corners and the midpoint of
	 * each side, from the same two offsets the faces are drawn with, so the
	 * points follow the Top Height and Depth handles.
	 */
	mxShapeOliabakSwitch.prototype.getConstraints = function(style, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return [];
		}

		var dy = Math.max(0, Math.min(h * 0.9, parseFloat(
			mxUtils.getValue(style, 'size', this.size))));
		var dx = Math.max(0, Math.min(w * 0.9, parseFloat(
			mxUtils.getValue(style, 'depth', this.depth))));

		if (!(dy > 0) && !(dx > 0))
		{
			// Both offsets zero draws a plain rectangle.
			return boxConstraints();
		}

		return outlineConstraints([[0, dy], [dx, 0], [w, 0], [w, h - dy],
			[w - dx, h], [0, h]], w, h);
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.switch', mxShapeOliabakSwitch);

	/**
	 * A spine switch: the Layer 3 Switch with a fabric cap stacked on it, one
	 * cell, so it moves, resizes and connects as a single device.
	 *
	 * Cap and switch are one isometric box split across its front and right
	 * faces, so the cap sits directly on the switch and they share one top
	 * face. The switch panel is the stencil's own geometry, redrawn here
	 * because a stencil cannot carry a second part. The cap carries the
	 * fabric mark: two nodes above, three below, every upper node joined to
	 * every lower one. 'capSize' is the cap panel's share of the height and
	 * has a handle on the left edge.
	 */
	function mxShapeOliabakSpineSwitch(bounds, fill, stroke, strokewidth)
	{
		mxShape.call(this);
		this.bounds = bounds;
		this.fill = fill;
		this.stroke = stroke;
		this.strokewidth = (strokewidth != null) ? strokewidth : 1;
	};

	mxUtils.extend(mxShapeOliabakSpineSwitch, mxShape);

	mxShapeOliabakSpineSwitch.prototype.capSize = 0.25;

	mxShapeOliabakSpineSwitch.prototype.customProperties = [
		{name: 'capSize', dispName: 'Cap Height', type: 'float', min: 0.1, max: 0.5,
			step: 0.01, defVal: 0.25},
		{name: 'strokeColor2', dispName: 'Marking Color', type: 'color',
			defVal: '#CC0000'}
	];

	// The cube in stencil units, from stencils/cisco/switches.xml,
	// "Layer 3 Switch" (40.33 by 40): its eight arrows, filled, and the
	// center disc as cubic segments.
	var L3_W = 40.33, L3_H = 40;
	var L3_ARROWS = [
		[[18.67,17],[18.67,9.34],[20,9.34],[18,6.67],[16.33,9.34],[17.33,9.34],[17.33,17]],
		[[14.67,18.34],[9.33,12.67],[10.33,12],[7,11.34],[7.67,14.67],[8.33,13.67],[14,19]],
		[[12.67,22],[5,22],[5,20.67],[2.33,22.34],[5,24.34],[5,23],[12.67,23]],
		[[14,25.67],[8.33,31.34],[7.67,30.34],[7,33.67],[10.33,33],[9.33,32],[14.67,26.67]],
		[[17.33,27.67],[17.33,35.34],[16.33,35.34],[18,38.34],[20,35.34],[18.67,35.34],[18.67,27.67]],
		[[21.33,26.67],[27,32],[26,33],[29.33,33.67],[28.67,30.34],[27.67,31.34],[22.33,25.67]],
		[[23.33,23],[31,23],[31,24.34],[34,22.34],[31,20.67],[31,22],[23.33,22]],
		[[22.33,19],[27.67,13.67],[28.67,14.67],[29.33,11.34],[26,12],[27,12.67],[21.33,18.34]]
	];
	var L3_DISC = [[22.67,29],
		[26.33,26.34,27.33,21.34,24.67,17.67],
		[22.33,14,17.33,13.34,13.67,15.67],
		[10,18.34,9,23.34,11.67,27],
		[14.33,30.67,19.33,31.67,22.67,29]];

	/**
	 * The stack's proportions in cell pixels. The depth offsets follow the
	 * width, as the stencil's do, so the box keeps the stencil's angle at any
	 * size; the cap panel is a share of the height below the top face.
	 */
	mxShapeOliabakSpineSwitch.prototype.getStack = function(style, w, h)
	{
		var f = parseFloat(mxUtils.getValue(style, 'capSize', this.capSize));
		f = Math.max(0.1, Math.min(0.5, isNaN(f) ? this.capSize : f));
		var dy = Math.min(h * 0.3, w * 4.67 / L3_W);

		return {dx: w * 4.66 / L3_W, dy: dy, back: w * 6.33 / L3_W,
			split: dy + h * f};
	};

	mxShapeOliabakSpineSwitch.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return;
		}

		var g = this.getStack(this.style, w, h);
		var dx = g.dx, dy = g.dy, split = Math.min(g.split, h - 1);
		var fw = w - dx;
		var mark = mxUtils.getValue(this.style, 'strokeColor2', '#CC0000');
		var fill = mxUtils.getValue(this.style, 'fillColor', '#C8C8C8');

		c.translate(x, y);
		// Round joins, as the stencil sets, so the sharp corners where the
		// right face meets the top do not spike past the outline.
		c.setLineJoin('round');

		// Front panels, cap then switch.
		c.begin();
		c.moveTo(0, dy);
		c.lineTo(fw, dy);
		c.lineTo(fw, split);
		c.lineTo(0, split);
		c.close();
		c.moveTo(0, split);
		c.lineTo(fw, split);
		c.lineTo(fw, h);
		c.lineTo(0, h);
		c.close();
		c.fillAndStroke();
		c.setShadow(false);

		// Right face, split at the same height so the seam runs round.
		c.begin();
		c.moveTo(fw, dy);
		c.lineTo(w, 0);
		c.lineTo(w, split - dy);
		c.lineTo(fw, split);
		c.close();
		c.moveTo(fw, split);
		c.lineTo(w, split - dy);
		c.lineTo(w, h - dy);
		c.lineTo(fw, h);
		c.close();
		c.fillAndStroke();

		// One top face for the whole stack.
		c.begin();
		c.moveTo(g.back, 0);
		c.lineTo(0, dy);
		c.lineTo(fw, dy);
		c.lineTo(w, 0);
		c.close();
		c.fillAndStroke();

		// Switch markings: the stencil's front face (x 0 to 35.67, y 4.67
		// to 40) mapped onto the switch panel.
		var sx = fw / 35.67, sy = (h - split) / (L3_H - 4.67);
		var px = function(u) { return u * sx; };
		var py = function(v) { return split + (v - 4.67) * sy; };

		c.setFillColor(mark);

		for (var i = 0; i < L3_ARROWS.length; i++)
		{
			var poly = L3_ARROWS[i];
			c.begin();
			c.moveTo(px(poly[0][0]), py(poly[0][1]));

			for (var k = 1; k < poly.length; k++)
			{
				c.lineTo(px(poly[k][0]), py(poly[k][1]));
			}

			c.close();
			c.fill();
		}

		// The disc is ringed in the body color, as the stencil does, so it
		// stands clear of the arrow tails.
		c.begin();
		c.moveTo(px(L3_DISC[0][0]), py(L3_DISC[0][1]));

		for (var j = 1; j < L3_DISC.length; j++)
		{
			var s = L3_DISC[j];
			c.curveTo(px(s[0]), py(s[1]), px(s[2]), py(s[3]), px(s[4]), py(s[5]));
		}

		c.close();
		c.setStrokeColor(fill);
		c.setStrokeWidth(Math.max(0.5, 0.67 * Math.min(sx, sy)));
		c.fillAndStroke();

		// The fabric mark, centered on the cap panel.
		var fh = split - dy;
		var gh = fh * 0.7;
		var gw = Math.min(fw * 0.8, gh * 2.4);
		var gx = (fw - gw) / 2, gy = dy + (fh - gh) / 2;
		var nw = gw * 0.2, nh = gh * 0.32;
		var upper = [0.3, 0.7], lower = [0.1, 0.5, 0.9];

		c.setStrokeColor(mark);
		c.setStrokeWidth(Math.max(0.75, gh * 0.09));

		for (var a = 0; a < upper.length; a++)
		{
			for (var b = 0; b < lower.length; b++)
			{
				c.begin();
				c.moveTo(gx + upper[a] * gw, gy + nh);
				c.lineTo(gx + lower[b] * gw, gy + gh - nh);
				c.stroke();
			}
		}

		var nodes = [];

		for (a = 0; a < upper.length; a++)
		{
			nodes.push([gx + upper[a] * gw, gy + nh / 2]);
		}

		for (b = 0; b < lower.length; b++)
		{
			nodes.push([gx + lower[b] * gw, gy + gh - nh / 2]);
		}

		for (var n = 0; n < nodes.length; n++)
		{
			c.rect(nodes[n][0] - nw / 2, nodes[n][1] - nh / 2, nw, nh);
			c.fill();
		}
	};

	/**
	 * The stack's outline, plus the middle of the switch panel on each side,
	 * so links can land on the cap from above and on the switch from the
	 * sides and below.
	 */
	mxShapeOliabakSpineSwitch.prototype.getConstraints = function(style, w, h)
	{
		if (!(w > 0) || !(h > 0))
		{
			return [];
		}

		var g = this.getStack(style, w, h);

		return outlineConstraints([[0, g.dy], [g.back, 0], [w, 0],
			[w, h - g.dy], [w - g.dx, h], [0, h]], w, h).concat(
			[cp(0, (g.split + h) / 2 / h), cp(1, (g.split + h) / 2 / h - g.dy / 2 / h)]);
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.spineSwitch', mxShapeOliabakSpineSwitch);

	// ---------------------------------------------------------------------
	// Boxes
	// ---------------------------------------------------------------------

	// What a corner can be. Square and rounded are the everyday pair; snipped
	// and scooped cost nothing, since all four are the same walk with a
	// different segment at the turn, and they cover the chamfered and keyhole
	// boxes draw.io otherwise offers only as separate fixed shapes.
	var CORNER_KINDS = [
		{val: 'round', dispName: 'Rounded'},
		{val: 'square', dispName: 'Square'},
		{val: 'snip', dispName: 'Snipped'},
		{val: 'scoop', dispName: 'Scooped'}
	];

	/**
	 * A rectangle whose four corners are set one at a time.
	 *
	 * draw.io rounds a rectangle all four corners at once: 'rounded=1' carries
	 * a single arcSize and no way to say which corners it applies to. The
	 * Basic library fills part of the gap with fixed shapes, one corner, two
	 * diagonal corners, three corners, but there is nothing for the commonest
	 * case of all, one rounded side: a box whose top is round and whose bottom
	 * is square, the head of a card, a tab, a pill cut in half.
	 *
	 * One shape with four independent corners rather than a family of shapes,
	 * so a box is changed after it is drawn instead of swapped for a different
	 * one, and the palette entries are only starting values.
	 *
	 * 'size' is the corner in pixels and is shared by all four, which is what
	 * makes a box with two rounded corners read as one object. It is clamped
	 * to half the shorter side, so two corners on the same edge can meet but
	 * never overrun each other.
	 *
	 * Each edge's line can be switched off on its own, under the same 'top',
	 * 'right', 'bottom' and 'left' keys draw.io's Partial Rectangle uses, so a
	 * tab can sit on a card without a double line where they meet. The fill
	 * keeps the whole outline; only the stroke skips the hidden edges. A
	 * corner is drawn while either of its edges is, so a visible line curves
	 * off and ends rather than stopping short of its own corner.
	 */
	function mxShapeOliabakCornerRect()
	{
		mxActor.call(this);
	};

	mxUtils.extend(mxShapeOliabakCornerRect, mxActor);

	mxShapeOliabakCornerRect.prototype.size = 12;

	mxShapeOliabakCornerRect.prototype.customProperties = [
		{name: 'size', dispName: 'Corner Size', type: 'float', min: 0, defVal: 12},
		{name: 'cornerTL', dispName: 'Top Left', type: 'enum', defVal: 'round',
			enumList: CORNER_KINDS},
		{name: 'cornerTR', dispName: 'Top Right', type: 'enum', defVal: 'round',
			enumList: CORNER_KINDS},
		{name: 'cornerBR', dispName: 'Bottom Right', type: 'enum', defVal: 'round',
			enumList: CORNER_KINDS},
		{name: 'cornerBL', dispName: 'Bottom Left', type: 'enum', defVal: 'round',
			enumList: CORNER_KINDS},
		{name: 'top', dispName: 'Top Line', type: 'bool', defVal: true},
		{name: 'right', dispName: 'Right Line', type: 'bool', defVal: true},
		{name: 'bottom', dispName: 'Bottom Line', type: 'bool', defVal: true},
		{name: 'left', dispName: 'Left Line', type: 'bool', defVal: true}
	];

	/**
	 * The turn at one corner, from where the incoming edge stopped to where
	 * the outgoing edge starts. Both points are already r away from the corner
	 * itself, so a square corner is those two points collapsed onto it and
	 * every other kind is one segment between the same pair.
	 */
	mxShapeOliabakCornerRect.prototype.paintCorner = function(c, kind, r, ex, ey)
	{
		if (r <= 0)
		{
			// Square: the walk already arrived at the corner point.
			return;
		}

		if (kind == 'snip')
		{
			c.lineTo(ex, ey);
		}
		else
		{
			// Sweep 1 turns the arc the way the walk is going and rounds the
			// corner off; sweep 0 turns it back on itself and scoops it out.
			c.arcTo(r, r, 0, 0, (kind == 'scoop') ? 0 : 1, ex, ey);
		}
	};

	// Which of the four edges are drawn, clockwise from the top. The outline
	// pass (selection preview, highlight) always shows every edge.
	mxShapeOliabakCornerRect.prototype.getEdges = function()
	{
		var keys = ['top', 'right', 'bottom', 'left'];
		var edges = [];

		for (var i = 0; i < 4; i++)
		{
			edges[i] = this.outline ||
				mxUtils.getValue(this.style, keys[i], '1') != '0';
		}

		return edges;
	};

	/**
	 * Walks the outline clockwise from the top edge: run along an edge, turn
	 * the corner at its end, four times. A square corner leaves nothing to
	 * turn, which is why the same four steps draw every combination.
	 *
	 * With 'edges' the pen lifts over each hidden edge and over any corner
	 * both of whose edges are hidden, and the path is left open, since a
	 * close would join the last visible run back to wherever the pen last
	 * came down. Without it the full outline is drawn and closed.
	 */
	mxShapeOliabakCornerRect.prototype.walk = function(c, w, h, edges)
	{
		var size = Math.max(0, Math.min(w / 2, h / 2, parseFloat(
			mxUtils.getValue(this.style, 'size', this.size))));
		var keys = ['cornerTL', 'cornerTR', 'cornerBR', 'cornerBL'];
		var kind = [];
		var r = [];

		for (var i = 0; i < 4; i++)
		{
			kind[i] = mxUtils.getValue(this.style, keys[i], 'round');
			r[i] = (kind[i] == 'square') ? 0 : size;
		}

		// Each edge's far end, then the corner's far end, clockwise. Corner i
		// sits between edge i - 1 and edge i.
		var ends = [
			[w - r[1], 0], [w, r[1]],
			[w, h - r[2]], [w - r[2], h],
			[r[3], h], [0, h - r[3]],
			[0, r[0]], [r[0], 0]
		];

		c.moveTo(r[0], 0);

		for (var i = 0; i < 4; i++)
		{
			var e = ends[i * 2];
			var k = ends[i * 2 + 1];
			var ci = (i + 1) % 4;

			if (edges == null || edges[i])
			{
				c.lineTo(e[0], e[1]);
			}
			else
			{
				c.moveTo(e[0], e[1]);
			}

			if (edges == null || edges[i] || edges[ci])
			{
				this.paintCorner(c, kind[ci], r[ci], k[0], k[1]);
			}
			else
			{
				c.moveTo(k[0], k[1]);
			}
		}

		if (edges == null)
		{
			c.close();
		}
	};

	mxShapeOliabakCornerRect.prototype.redrawPath = function(c, x, y, w, h)
	{
		this.walk(c, w, h, null);
	};

	mxShapeOliabakCornerRect.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		var edges = this.getEdges();

		if (edges[0] && edges[1] && edges[2] && edges[3])
		{
			mxActor.prototype.paintVertexShape.apply(this, arguments);

			return;
		}

		// Fill the whole box first, then stroke only the edges that are on.
		// Two passes rather than one, since a filled path strokes every
		// segment it has.
		c.translate(x, y);
		c.begin();
		this.walk(c, w, h, null);
		c.fill();
		c.begin();
		this.walk(c, w, h, edges);
		c.stroke();
	};

	mxShapeOliabakCornerRect.prototype.constraints = null;

	// The rectangle's own connection points, minus the four corners, which on
	// this shape may be cut away.
	mxShapeOliabakCornerRect.prototype.getConstraints = function(style, w, h)
	{
		var constr = [];

		for (var i = 1; i <= 3; i++)
		{
			constr.push(new mxConnectionConstraint(new mxPoint(i * 0.25, 0), false));
			constr.push(new mxConnectionConstraint(new mxPoint(i * 0.25, 1), false));
			constr.push(new mxConnectionConstraint(new mxPoint(0, i * 0.25), false));
			constr.push(new mxConnectionConstraint(new mxPoint(1, i * 0.25), false));
		}

		return constr;
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.cornerRect',
		mxShapeOliabakCornerRect);

	// ---------------------------------------------------------------------
	// Annotations
	// ---------------------------------------------------------------------

	/**
	 * A square span bracket: a run with a short return at each end, the mark
	 * used to say "all of this" above or below a group of things.
	 *
	 * draw.io has a curly bracket and a dimension line but nothing square, so
	 * this is the one annotation here that had to be drawn rather than
	 * gathered. Built on mxActor the way CurlyBracketShape is, which means the
	 * stock rounded and arcSize styles round the corners, and direction turns
	 * it to face any way without a second shape.
	 *
	 * The height is the depth of the returns, so resizing sets the tick length
	 * and no extra parameter is needed. Unfilled: a bracket is a mark, not a
	 * container, and a fill would hide whatever it is bracketing.
	 */
	function mxShapeOliabakBracket()
	{
		mxActor.call(this);
	};

	mxUtils.extend(mxShapeOliabakBracket, mxActor);

	mxShapeOliabakBracket.prototype.redrawPath = function(c, x, y, w, h)
	{
		c.setFillColor(null);

		var arcSize = mxUtils.getValue(this.style, mxConstants.STYLE_ARCSIZE,
			mxConstants.LINE_ARCSIZE) / 2;

		this.addPoints(c, [new mxPoint(0, h), new mxPoint(0, 0),
			new mxPoint(w, 0), new mxPoint(w, h)], this.isRounded, arcSize, false);
		c.end();
	};

	// The run and the two returns. A bracket is a mark laid over something
	// else, so it gets points where it is drawn and none across the middle,
	// where an edge would end on empty page.
	mxShapeOliabakBracket.prototype.constraints = [cp(0, 1), cp(0, 0),
		cp(0.25, 0), cp(0.5, 0), cp(0.75, 0), cp(1, 0), cp(1, 1)];

	mxCellRenderer.registerShape('mxgraph.oliabak.bracket', mxShapeOliabakBracket);

	/**
	 * The same bracket with a stem, for pointing the span at a label rather
	 * than just sitting over it. 'size' is how far the stem reaches, as a
	 * share of the height, and 'position' is where along the run it leaves,
	 * as a share of the width. One handle sets both: along the run slides
	 * the stem, across it sets the reach.
	 */
	function mxShapeOliabakBracketStem()
	{
		mxActor.call(this);
	};

	mxUtils.extend(mxShapeOliabakBracketStem, mxActor);

	mxShapeOliabakBracketStem.prototype.size = 0.4;
	mxShapeOliabakBracketStem.prototype.position = 0.5;

	mxShapeOliabakBracketStem.prototype.customProperties = [
		{name: 'size', dispName: 'Stem', type: 'float', min: 0, max: 1, defVal: 0.4},
		{name: 'position', dispName: 'Stem Position', type: 'float', min: 0, max: 1, defVal: 0.5}
	];

	mxShapeOliabakBracketStem.prototype.redrawPath = function(c, x, y, w, h)
	{
		c.setFillColor(null);

		var st = Math.max(0, Math.min(1, parseFloat(
			mxUtils.getValue(this.style, 'size', this.size)))) * h;
		var px = Math.max(0, Math.min(1, parseFloat(
			mxUtils.getValue(this.style, 'position', this.position)))) * w;
		var arcSize = mxUtils.getValue(this.style, mxConstants.STYLE_ARCSIZE,
			mxConstants.LINE_ARCSIZE) / 2;

		// The run, then back to the stem's foot and out along it.
		this.addPoints(c, [new mxPoint(0, h), new mxPoint(0, st),
			new mxPoint(w, st), new mxPoint(w, h)], this.isRounded, arcSize, false);
		c.moveTo(px, st);
		c.lineTo(px, 0);
		c.end();
	};

	// The same points on the run, lowered by however far the stem reaches,
	// plus the tip of the stem, which is what this mark points with.
	mxShapeOliabakBracketStem.prototype.getConstraints = function(style, w, h)
	{
		var st = Math.max(0, Math.min(1, parseFloat(
			mxUtils.getValue(style, 'size', this.size))));
		var pos = Math.max(0, Math.min(1, parseFloat(
			mxUtils.getValue(style, 'position', this.position))));

		return [cp(0, 1), cp(0, st), cp(0.25, st), cp(0.5, st), cp(0.75, st),
			cp(1, st), cp(1, 1), cp(pos, 0)];
	};

	mxCellRenderer.registerShape('mxgraph.oliabak.bracketStem',
		mxShapeOliabakBracketStem);

	// ---------------------------------------------------------------------
	// Cylinder label
	// ---------------------------------------------------------------------

	/**
	 * Text wrapped around a cylinder, with the perspective a real label on a
	 * pipe or a drum would have.
	 *
	 * A cylinder of radius R seen from the side projects a surface point at
	 * angle t to x = R sin t, and foreshortens it horizontally by cos t. So
	 * characters laid at even angles around the cylinder land at sine-spaced
	 * x positions, bunching towards the edges on their own, and each one is
	 * squashed by the cosine of where it sits. That is the whole trick: no
	 * approximation, just the projection.
	 *
	 * Angles are handed out in proportion to how wide each character actually
	 * is, measured through a canvas context, so an l takes less of the drum
	 * than a W. Spreading them evenly instead makes narrow letters float in
	 * gaps, which is what gives most faked barrel text away.
	 *
	 * Drawn as SVG directly rather than through the canvas, because every
	 * character needs its own transform. Unfilled and unstroked by default so
	 * it can be laid straight over an existing cylinder.
	 */
	function mxShapeOliabakCylinderLabel(bounds, fill, stroke, strokewidth)
	{
		mxShape.call(this);
		this.bounds = bounds;
		this.fill = fill;
		this.stroke = stroke;
		this.strokewidth = (strokewidth != null) ? strokewidth : 1;
	};

	mxUtils.extend(mxShapeOliabakCylinderLabel, mxShape);

	mxShapeOliabakCylinderLabel.prototype.customProperties = [
		{name: 'wrapAngle', dispName: 'Wrap', type: 'float', min: 10, max: 300,
			defVal: 150},
		{name: 'wrapSag', dispName: 'Curve', type: 'float', min: -1, max: 1,
			defVal: 0},
		{name: 'wrapFlip', dispName: 'Inside Out', type: 'bool', defVal: false}
	];

	// One context for measuring, kept because creating a canvas per repaint
	// is far more expensive than the measuring itself.
	var wrapMeasureCtx = null;

	function wrapCharWidths(text, font)
	{
		if (wrapMeasureCtx == null)
		{
			try
			{
				wrapMeasureCtx = document.createElement('canvas').getContext('2d');
			}
			catch (e)
			{
				wrapMeasureCtx = false;
			}
		}

		var out = [];

		if (wrapMeasureCtx)
		{
			wrapMeasureCtx.font = font;

			for (var i = 0; i < text.length; i++)
			{
				out.push(Math.max(0.001, wrapMeasureCtx.measureText(text.charAt(i)).width));
			}
		}
		else
		{
			// No canvas: fall back to even spacing rather than no label.
			for (var i = 0; i < text.length; i++)
			{
				out.push(1);
			}
		}

		return out;
	};

	mxShapeOliabakCylinderLabel.prototype.paintVertexShape = function(c, x, y, w, h)
	{
		// Anything the style asks for behind the text, normally nothing.
		if (mxUtils.getValue(this.style, mxConstants.STYLE_FILLCOLOR,
			mxConstants.NONE) != mxConstants.NONE ||
			mxUtils.getValue(this.style, mxConstants.STYLE_STROKECOLOR,
			mxConstants.NONE) != mxConstants.NONE)
		{
			c.rect(x, y, w, h);
			c.fillAndStroke();
		}

		this.paintWrappedLabel(c, x, y, w, h);
	};

	mxShapeOliabakCylinderLabel.prototype.paintWrappedLabel = function(c, x, y, w, h)
	{
		this.releaseWrap();

		if (this.state == null || c.root == null ||
			typeof c.createElement !== 'function' || !(w > 0))
		{
			return;
		}

		var graph = this.state.view.graph;

		if (graph.cellEditor != null &&
			graph.cellEditor.editingCell == this.state.cell)
		{
			return;
		}

		var text = graph.convertValueToString(this.state.cell);

		if (text == null || text.length == 0)
		{
			return;
		}

		var fontSize = mxUtils.getValue(this.style, mxConstants.STYLE_FONTSIZE,
			mxConstants.DEFAULT_FONTSIZE);
		var fontFamily = mxUtils.getValue(this.style, mxConstants.STYLE_FONTFAMILY,
			mxConstants.DEFAULT_FONTFAMILY);
		var fontStyle = mxUtils.getValue(this.style, mxConstants.STYLE_FONTSTYLE, 0);
		var bold = (fontStyle & mxConstants.FONT_BOLD) == mxConstants.FONT_BOLD;
		var italic = (fontStyle & mxConstants.FONT_ITALIC) == mxConstants.FONT_ITALIC;

		var arc = Math.max(10, Math.min(300,
			mxUtils.getValue(this.style, 'wrapAngle', 150))) * Math.PI / 180;
		var sag = Math.max(-1, Math.min(1,
			mxUtils.getValue(this.style, 'wrapSag', 0)));
		var flip = mxUtils.getValue(this.style, 'wrapFlip', '0') != '0';

		// The drum's radius, chosen so the wrap spans exactly the cell width.
		var R = w / (2 * Math.sin(arc / 2));
		var cx = x + w / 2;
		var cy = y + h / 2;
		var sagPx = sag * h / 2;

		var widths = wrapCharWidths(text,
			(italic ? 'italic ' : '') + (bold ? 'bold ' : '') +
			fontSize + 'px ' + fontFamily);
		var total = 0;

		for (var i = 0; i < widths.length; i++)
		{
			total += widths[i];
		}

		var s = c.state;
		var sc = s.scale;
		var group = c.createElement('g');

		if (s.transform != null && s.transform.length > 0)
		{
			group.setAttribute('transform', s.transform);
		}

		if (s.alpha < 1)
		{
			group.setAttribute('opacity', s.alpha);
		}

		var run = 0;

		for (var i = 0; i < text.length; i++)
		{
			var ch = text.charAt(i);

			// The angle of this character's centre, its share of the wrap.
			var t = (run + widths[i] / 2) / total;
			run += widths[i];

			var a = (flip ? -1 : 1) * (-arc / 2 + t * arc);
			var cos = Math.cos(a);

			if (ch === ' ' || Math.abs(cos) < 0.02)
			{
				continue;
			}

			var px = cx + R * Math.sin(a);
			// Positive curve drops the ends, the way a band low on a drum
			// reads; negative lifts them.
			var py = cy + sagPx * (1 - Math.cos(a));
			// Follow the band's slope so characters sit on it rather than
			// across it. d/da of the y above, over d/da of the x.
			var slope = (Math.abs(sagPx) < 0.01) ? 0 :
				Math.atan2(sagPx * Math.sin(a), R * Math.cos(a)) * 180 / Math.PI;

			var el = c.createElement('text');
			el.setAttribute('font-size', (fontSize * sc) + 'px');
			el.setAttribute('font-family', mxUtils.parseCssFontFamily(fontFamily));
			el.setAttribute('fill', mxUtils.getValue(this.style,
				mxConstants.STYLE_FONTCOLOR, '#000000'));
			el.setAttribute('text-anchor', 'middle');
			el.setAttribute('dominant-baseline', 'central');

			if (bold)
			{
				el.setAttribute('font-weight', 'bold');
			}

			if (italic)
			{
				el.setAttribute('font-style', 'italic');
			}

			// Squash by the cosine: that is the foreshortening, and it is what
			// makes the text sit on the surface rather than in front of it.
			el.setAttribute('transform',
				'translate(' + c.format((px + s.dx) * sc) + ',' +
				c.format((py + s.dy) * sc) + ')' +
				(slope != 0 ? ' rotate(' + c.format(slope) + ')' : '') +
				' scale(' + c.format(Math.abs(cos)) + ',1)');

			mxUtils.write(el, ch);
			group.appendChild(el);
		}

		c.root.appendChild(group);
		this._wrapGroup = group;
	};

	mxShapeOliabakCylinderLabel.prototype.releaseWrap = function()
	{
		if (this._wrapGroup != null && this._wrapGroup.parentNode != null)
		{
			this._wrapGroup.parentNode.removeChild(this._wrapGroup);
		}

		this._wrapGroup = null;
	};

	mxShapeOliabakCylinderLabel.prototype.destroy = function()
	{
		this.releaseWrap();
		mxShape.prototype.destroy.apply(this, arguments);
	};

	// The label is a flat overlay laid on a drum someone else drew, so its
	// cell is its outline.
	mxShapeOliabakCylinderLabel.prototype.constraints = boxConstraints();

	mxCellRenderer.registerShape('mxgraph.oliabak.cylinderLabel',
		mxShapeOliabakCylinderLabel);

	// ---------------------------------------------------------------------
	// Edge lines on stock shapes
	// ---------------------------------------------------------------------

	/**
	 * The per-edge line switch the Box shapes have, added to draw.io's own
	 * polygons: Rectangle and Rounded Rectangle, Parallelogram, Trapezoid,
	 * Diamond, Hexagon and Triangle.
	 *
	 * Every one of them is a closed polygon walked through mxShape.addPoints,
	 * which rounds each corner with one quadratic when 'rounded' is on. The
	 * walk below is the same geometry with a pen that lifts: the fill pass
	 * closes the whole outline, the stroke pass skips any edge whose key is
	 * 0 and any corner both of whose edges are hidden. A corner with one edge
	 * showing is drawn, so a visible line curves off and ends rather than
	 * stopping short of its own corner.
	 *
	 * The keys name the edges as the shape sits in its palette orientation,
	 * before any 'direction' or rotation: 'top', 'right', 'bottom' and 'left'
	 * for the four-sided shapes, the same keys draw.io's Partial Rectangle
	 * uses, and 'topRight', 'bottomRight', 'bottomLeft' and 'topLeft' for the
	 * slanted edges of a diamond or hexagon. Nothing changes until a key is
	 * set to 0, so every diagram saved before this looks as it did.
	 *
	 * Wired by patching addPoints on each shape's prototype, under a guard
	 * that fires only for a closed walk with no excluded corners: the shape's
	 * own redrawPath still supplies the points, so slope, size, fixedSize and
	 * arcSize keep working, and the fillAndStroke the shape calls afterwards
	 * meets an empty path and adds nothing. The rectangle does not go through
	 * addPoints, so its paintBackground is wrapped instead and the corner
	 * radius is worked out the way the original does.
	 */

	// Returns the visibility of each edge in key order, or null when every
	// edge is on (or this is the outline pass) and the stock painter should
	// run untouched.
	function hiddenEdges(shape, keys)
	{
		if (shape.outline || shape.style == null)
		{
			return null;
		}

		var edges = [];
		var any = false;

		for (var i = 0; i < keys.length; i++)
		{
			edges[i] = mxUtils.getValue(shape.style, keys[i], '1') != '0';
			any = any || !edges[i];
		}

		return (any) ? edges : null;
	};

	/**
	 * Emits the closed polygon pts, with each corner rounded by arcSize when
	 * rounded is set, exactly as mxShape.addPoints would. With edges the pen
	 * lifts over hidden edges and the path is left open; without it the path
	 * is closed.
	 */
	function edgePath(c, pts, rounded, arcSize, edges)
	{
		var n = pts.length;
		var a = [];
		var b = [];

		// Where each corner's arc starts (a, on the incoming edge) and ends
		// (b, on the outgoing edge). A square corner has both on the point.
		for (var i = 0; i < n; i++)
		{
			var p = pts[i];
			var prev = pts[(i + n - 1) % n];
			var next = pts[(i + 1) % n];
			var d1 = Math.sqrt(Math.pow(prev.x - p.x, 2) + Math.pow(prev.y - p.y, 2));
			var d2 = Math.sqrt(Math.pow(next.x - p.x, 2) + Math.pow(next.y - p.y, 2));

			if (rounded && d1 > 0 && d2 > 0)
			{
				var r1 = Math.min(arcSize, d1 / 2) / d1;
				var r2 = Math.min(arcSize, d2 / 2) / d2;
				a[i] = new mxPoint(p.x + (prev.x - p.x) * r1, p.y + (prev.y - p.y) * r1);
				b[i] = new mxPoint(p.x + (next.x - p.x) * r2, p.y + (next.y - p.y) * r2);
			}
			else
			{
				a[i] = p;
				b[i] = p;
			}
		}

		c.moveTo(b[0].x, b[0].y);

		for (var i = 0; i < n; i++)
		{
			var j = (i + 1) % n;

			// Edge i runs from corner i's arc end to corner j's arc start.
			if (edges == null || edges[i])
			{
				c.lineTo(a[j].x, a[j].y);
			}
			else
			{
				c.moveTo(a[j].x, a[j].y);
			}

			// Corner j sits between edge i and edge j.
			if (a[j] != b[j])
			{
				if (edges == null || edges[i] || edges[j])
				{
					c.quadTo(pts[j].x, pts[j].y, b[j].x, b[j].y);
				}
				else
				{
					c.moveTo(b[j].x, b[j].y);
				}
			}
		}

		if (edges == null)
		{
			c.close();
		}
	};

	// Fill the whole polygon, then stroke only the edges that are on. The
	// canvas is left on a fresh empty path so a fillAndStroke that follows
	// adds nothing.
	function paintEdges(c, pts, rounded, arcSize, edges)
	{
		c.begin();
		edgePath(c, pts, rounded, arcSize, null);
		c.fill();
		c.begin();
		edgePath(c, pts, rounded, arcSize, edges);
		c.stroke();
		c.begin();
	};

	function lineProps(keys, names)
	{
		var props = [];

		for (var i = 0; i < keys.length; i++)
		{
			props.push({name: keys[i], dispName: names[i] + ' Line', type: 'bool',
				defVal: true});
		}

		return props;
	};

	// Gives a stock shape the switch: its addPoints does the two passes when
	// an edge is off, and its Property panel lists the keys. Skipped quietly
	// when the shape is not registered, as in a trimmed embed build.
	function addEdgeLines(shapeName, keys, names)
	{
		var ctor = mxCellRenderer.defaultShapes[shapeName];

		if (ctor == null)
		{
			return;
		}

		var proto = ctor.prototype;
		var addPoints0 = proto.addPoints;

		proto.addPoints = function(c, pts, rounded, arcSize, close, exclude, initialMove)
		{
			var edges = (close && exclude == null && pts != null &&
				pts.length == keys.length) ? hiddenEdges(this, keys) : null;

			if (edges == null)
			{
				addPoints0.apply(this, arguments);
			}
			else
			{
				paintEdges(c, pts, rounded, arcSize, edges);
			}
		};

		proto.customProperties = (proto.customProperties || []).concat(
			lineProps(keys, names));
	};

	var SIDES = ['top', 'right', 'bottom', 'left'];
	var SIDE_NAMES = ['Top', 'Right', 'Bottom', 'Left'];

	// Point order is each shape's own, from its redrawPath, so the keys are
	// listed in that order rather than clockwise from the top.
	addEdgeLines('parallelogram', ['left', 'top', 'right', 'bottom'],
		['Left', 'Top', 'Right', 'Bottom']);
	addEdgeLines('trapezoid', ['left', 'top', 'right', 'bottom'],
		['Left', 'Top', 'Right', 'Bottom']);
	addEdgeLines('rhombus', ['topRight', 'bottomRight', 'bottomLeft', 'topLeft'],
		['Top Right', 'Bottom Right', 'Bottom Left', 'Top Left']);
	addEdgeLines('hexagon', ['top', 'topRight', 'bottomRight', 'bottom',
		'bottomLeft', 'topLeft'],
		['Top', 'Top Right', 'Bottom Right', 'Bottom', 'Bottom Left', 'Top Left']);
	addEdgeLines('triangle', ['top', 'bottom', 'left'], ['Top', 'Bottom', 'Left']);

	// The rectangle draws itself with rect or roundrect rather than a point
	// walk, so its background painter is wrapped. The radius repeats the
	// original's arithmetic: a share of the shorter side, or the arcSize
	// itself when it is absolute. Subclasses that reuse this painter (label,
	// process, internal storage and others) inherit the switch unchanged.
	var rectPaintBackground0 = mxRectangleShape.prototype.paintBackground;

	mxRectangleShape.prototype.paintBackground = function(c, x, y, w, h)
	{
		var edges = hiddenEdges(this, SIDES);

		if (edges == null)
		{
			rectPaintBackground0.apply(this, arguments);

			return;
		}

		var r = 0;

		if (this.isRounded)
		{
			if (mxUtils.getValue(this.style, mxConstants.STYLE_ABSOLUTE_ARCSIZE, 0) == '1')
			{
				r = Math.min(w / 2, Math.min(h / 2, mxUtils.getValue(this.style,
					mxConstants.STYLE_ARCSIZE, mxConstants.LINE_ARCSIZE) / 2));
			}
			else
			{
				var f = mxUtils.getValue(this.style, mxConstants.STYLE_ARCSIZE,
					mxConstants.RECTANGLE_ROUNDING_FACTOR * 100) / 100;
				r = Math.min(w * f, h * f);
			}
		}

		paintEdges(c, [new mxPoint(x, y), new mxPoint(x + w, y),
			new mxPoint(x + w, y + h), new mxPoint(x, y + h)], r > 0, r, edges);
	};

	var rectProto = mxCellRenderer.prototype.defaultVertexShape.prototype;
	rectProto.customProperties = (rectProto.customProperties || []).concat(
		lineProps(SIDES, SIDE_NAMES));

	// Subclasses that declare their own property list (label, process,
	// internal storage and the like) shadow the rectangle's, so the panel
	// would not show the switch although the painter honours it. Append it
	// to each such list once.
	for (var name in mxCellRenderer.defaultShapes)
	{
		var proto = mxCellRenderer.defaultShapes[name].prototype;

		if (proto instanceof mxRectangleShape && proto != rectProto &&
			Object.prototype.hasOwnProperty.call(proto, 'customProperties') &&
			proto.customProperties != null)
		{
			var seen = false;

			for (var i = 0; i < proto.customProperties.length; i++)
			{
				seen = seen || proto.customProperties[i].name == 'top';
			}

			if (!seen)
			{
				proto.customProperties = proto.customProperties.concat(
					lineProps(SIDES, SIDE_NAMES));
			}
		}
	}

	// ---------------------------------------------------------------------
	// Handles
	// ---------------------------------------------------------------------

	// Graph.handleFactory is populated in grapheditor/Shapes.js, which always
	// loads before this file (the app bundle precedes shapes-14-6-5.min.js,
	// and in ?dev=1 this file is fetched on demand once a shape is used). It
	// is absent in embed mode, where custom handles are stubbed out.
	if (typeof Graph !== 'undefined' && Graph.handleFactory != null &&
		typeof Graph.createHandle === 'function')
	{
		/**
		 * The chord an edge's two ends define, in view coordinates, with the
		 * scale and translation needed to speak to a handle. Null when the
		 * edge has no ends yet or no length.
		 */
		function chordFrame(state)
		{
			var pts = state.absolutePoints;

			if (pts == null || pts.length < 2 ||
				pts[0] == null || pts[pts.length - 1] == null)
			{
				return null;
			}

			var p0 = pts[0];
			var p1 = pts[pts.length - 1];
			var dx = p1.x - p0.x;
			var dy = p1.y - p0.y;
			var len = Math.sqrt(dx * dx + dy * dy);

			if (len < 1)
			{
				return null;
			}

			return {p0: p0, p1: p1, len: len, ux: dx / len, uy: dy / len,
				s: state.view.scale, tr: state.view.translate};
		};

		/**
		 * The curvature handle, an orange diamond at the control point
		 * itself: a fraction along the chord (fixed for the arc, the style
		 * key posKey for the S-curve) and pushed out by the style key's
		 * percentage. Dragging it writes the perpendicular distance back as a
		 * percentage of the chord and leaves the position alone, so this
		 * gesture and the position handle's cannot be confused.
		 */
		function bowHandle(state, key, t, defVal, posKey, posDef)
		{
			return Graph.createHandle(state, [key], function(bounds)
			{
				var f = chordFrame(state);

				if (f == null)
				{
					return null;
				}

				var tt = (posKey != null) ? bowFraction(state.style, posKey, posDef) : t;
				var b = mxUtils.getValue(state.style, key, defVal) / 100 * f.len;

				return new mxPoint(
					(f.p0.x + f.ux * f.len * tt - f.uy * b) / f.s - f.tr.x,
					(f.p0.y + f.uy * f.len * tt + f.ux * b) / f.s - f.tr.y);
			}, function(bounds, pt)
			{
				var f = chordFrame(state);

				if (f == null)
				{
					return;
				}

				var px = (pt.x + f.tr.x) * f.s - f.p0.x;
				var py = (pt.y + f.tr.y) * f.s - f.p0.y;
				// Signed distance along the left-hand normal (-uy, ux).
				state.style[key] = Math.round((px * -f.uy + py * f.ux) / f.len * 100);
			});
		};

		/**
		 * The position handle, a blue dot riding the curve at its control
		 * point's fraction, so it sits on the hump it moves. Dragging it
		 * slides the hump along the chord and writes the fraction back as a
		 * percentage; the curvature key is untouched. Blue, the colour of
		 * the endpoints, because it moves a point of the curve rather than
		 * setting an amount. Built the way Graph.createHandle builds the
		 * orange ones, with the main handle image instead.
		 */
		function positionHandle(state, posKey, posDef)
		{
			var proto = mxCellRenderer.defaultShapes['mxgraph.oliabak.scurve'].prototype;
			var image = (mxVertexHandler.prototype.handleImage != null) ?
				mxVertexHandler.prototype.handleImage :
				mxVertexHandler.prototype.secondaryHandleImage;
			var handle = new mxHandle(state, null, image);

			handle.execute = function(me)
			{
				this.copyStyle(posKey);
			};

			handle.getPosition = function(bounds)
			{
				var f = chordFrame(state);

				if (f == null)
				{
					return null;
				}

				var bp = proto.getBowPoints.call({style: state.style, symmetric: false},
					[f.p0, f.p1]);

				if (bp == null)
				{
					return null;
				}

				// The cubic at the control point's own fraction.
				var tt = bowFraction(state.style, posKey, posDef);
				var m = 1 - tt;
				var x = m * m * m * bp[0].x + 3 * m * m * tt * bp[1].x +
					3 * m * tt * tt * bp[2].x + tt * tt * tt * bp[3].x;
				var y = m * m * m * bp[0].y + 3 * m * m * tt * bp[1].y +
					3 * m * tt * tt * bp[2].y + tt * tt * tt * bp[3].y;

				return new mxPoint(x / f.s - f.tr.x, y / f.s - f.tr.y);
			};

			handle.setPosition = function(bounds, pt)
			{
				var f = chordFrame(state);

				if (f == null)
				{
					return;
				}

				var px = (pt.x + f.tr.x) * f.s - f.p0.x;
				var py = (pt.y + f.tr.y) * f.s - f.p0.y;
				// Projection onto the chord, as a percentage of its length.
				state.style[posKey] = Math.round(Math.max(5, Math.min(95,
					(px * f.ux + py * f.uy) / f.len * 100)));
			};

			handle.ignoreGrid = true;

			return handle;
		};

		/**
		 * The gap handle, an orange diamond riding one of the two lines a
		 * little way in from an end, so the thing under the pointer is the
		 * line itself rather than a marker beside it. Dragging it writes the
		 * perpendicular distance back as the whole gap, each line running at
		 * half of it.
		 *
		 * There is one at each end, and because the second reads its segment
		 * backwards its left-hand normal points the other way, so the two
		 * handles land on opposite lines. That is where the stock Double
		 * connection puts its own width handles, and it is what was missing
		 * here: the shape had no entry in Graph.handleFactory at all.
		 */
		function gapHandle(state, start)
		{
			// The segment the handle rides. Taken from the end of the edge
			// rather than from the chord, because on a routed edge the
			// chord is not where either line runs.
			function seg()
			{
				var pts = state.absolutePoints;

				if (pts == null || pts.length < 2)
				{
					return null;
				}

				var n = pts.length - 1;
				var p0 = start ? pts[0] : pts[n];
				var p1 = start ? pts[1] : pts[n - 1];

				if (p0 == null || p1 == null)
				{
					return null;
				}

				var dx = p1.x - p0.x;
				var dy = p1.y - p0.y;
				var len = Math.sqrt(dx * dx + dy * dy);

				return (len < 1) ? null : {p0: p0, len: len,
					ux: dx / len, uy: dy / len,
					s: state.view.scale, tr: state.view.translate};
			};

			return Graph.createHandle(state, ['lineGap'], function(bounds)
			{
				var f = seg();

				if (f == null)
				{
					return null;
				}

				var gap = parseFloat(mxUtils.getValue(state.style, 'lineGap',
					DEFAULT_LINE_GAP));
				var d = Math.max(0, Math.min(200, isNaN(gap) ?
					DEFAULT_LINE_GAP : gap)) / 2 * f.s;
				// A quarter along, but never more than 40px in, so the handle
				// stays near the end it belongs to on a long edge and still
				// clears the arrowhead on a short one.
				var t = Math.min(f.len / 4, 40 * f.s);

				return new mxPoint(
					(f.p0.x + f.ux * t + f.uy * d) / f.s - f.tr.x,
					(f.p0.y + f.uy * t - f.ux * d) / f.s - f.tr.y);
			}, function(bounds, pt, me)
			{
				var f = seg();

				if (f == null)
				{
					return;
				}

				var px, py;

				if (me != null && typeof me.getGraphX === 'function')
				{
					// The pointer itself, not the point mxHandle hands over.
					// processEvent shifts that by a quarter of the handle's
					// size on BOTH axes to centre the handle under the cursor,
					// which is four pixels here. On a horizontal edge all four
					// fall on the gap; on a diagonal one the perpendicular
					// part of that (-4, -4) swings with the angle, so the same
					// drag would set a different gap depending on which way
					// the edge runs. Measuring from the pointer removes it.
					px = me.getGraphX() - f.p0.x;
					py = me.getGraphY() - f.p0.y;
				}
				else
				{
					px = (pt.x + f.tr.x) * f.s - f.p0.x;
					py = (pt.y + f.tr.y) * f.s - f.p0.y;
				}

				// Distance from the edge's own route, whichever side the
				// pointer is on, doubled: a line runs at half the gap.
				state.style['lineGap'] = Math.max(0, Math.min(200,
					Math.round(Math.abs(px * f.uy - py * f.ux) / f.s * 2)));
			});
		};

		// One handle on each of the two lines.
		Graph.handleFactory['mxgraph.oliabak.doubleLine'] = function(state)
		{
			return [gapHandle(state, true), gapHandle(state, false)];
		};

		// One handle: the arc paints symmetrically, so bow alone describes it.
		Graph.handleFactory['mxgraph.oliabak.arc'] = function(state)
		{
			var h = bowHandle(state, 'bow', 1 / 3, DEFAULT_BOW);

			return (h != null) ? [h] : null;
		};

		// Four handles: a blue position dot on each hump and an orange
		// curvature diamond at each control point.
		Graph.handleFactory['mxgraph.oliabak.scurve'] = function(state)
		{
			return [
				positionHandle(state, 'bowPos', DEFAULT_BOW_POS),
				positionHandle(state, 'bowPos2', DEFAULT_BOW_POS2),
				bowHandle(state, 'bow', 1 / 3, DEFAULT_BOW, 'bowPos', DEFAULT_BOW_POS),
				bowHandle(state, 'bow2', 2 / 3, -DEFAULT_BOW, 'bowPos2', DEFAULT_BOW_POS2)
			];
		};

		Graph.handleFactory['mxgraph.oliabak.ribbonArrow'] = function(state)
		{
			var proto = mxShapeOliabakRibbonArrow.prototype;
			function position(bounds, point)
			{
				return new mxPoint(bounds.x + point.x * bounds.width,
					bounds.y + point.y * bounds.height);
			}

			return [
				Graph.createHandle(state, ['ribbonTailWidth'], function(bounds)
				{
					return position(bounds, proto.getRibbonGeometry(state.style).tailInner);
				}, function(bounds, pt)
				{
					// Project onto the slanted tail cut in screen coordinates.
					var dx = bounds.width, dy = -0.586 * bounds.height;
					var denominator = dx * dx + dy * dy;

					if (denominator > 0)
					{
						var t = ((pt.x - bounds.x - 0.10 * bounds.width) * dx +
							(pt.y - bounds.y - bounds.height) * dy) / denominator;
						state.style['ribbonTailWidth'] = Math.round(
							Math.max(10, Math.min(30, t * 100)) * 10) / 10;
					}
				}, true),
				Graph.createHandle(state, ['ribbonHeadSize'], function(bounds)
				{
					return position(bounds, proto.getRibbonGeometry(state.style).barb);
				}, function(bounds, pt)
				{
					var dx = -0.42 * bounds.width, dy = 0.34 * bounds.height;
					var denominator = dx * dx + dy * dy;

					if (denominator > 0)
					{
						var size = ((pt.x - bounds.x - bounds.width) * dx +
							(pt.y - bounds.y - 0.07 * bounds.height) * dy) / denominator;
						state.style['ribbonHeadSize'] = Math.round(
							Math.max(70, Math.min(115, size * 100)) * 10) / 10;
					}
				}, true)
			];
		};

		/**
		 * Five handles on the curved block arrow: the tail on the outer
		 * edge, the head at the tip, the band on the inner edge midway, the
		 * crease on the centre line, and the head size at the head's outer
		 * corner. Angles are read off the
		 * ellipse in its own parametric sense, so a drag lands where the
		 * pointer is on a wide box as well as on a square one.
		 */
		Graph.handleFactory['mxgraph.oliabak.arcArrow'] = function(state)
		{
			var proto = mxCellRenderer.defaultShapes['mxgraph.oliabak.arcArrow'].prototype;

			function geo(bounds)
			{
				return proto.getArcArrowGeometry(state.style, bounds.x, bounds.y,
					bounds.width, bounds.height);
			};

			/**
			 * The angle of the point on the handle's own track, the centre
			 * ellipse pushed d outwards, that lies nearest the pointer.
			 *
			 * What this used to take was the pointer's angle about the
			 * centre, and that is not the same thing: on a flattened ellipse
			 * the angle races away from the pointer along the flat sides and
			 * crawls at the ends, so the handle overshot by up to seven times
			 * the distance dragged in one direction and barely moved in
			 * another. A nearest point makes the handle keep pace with the
			 * pointer whatever the box's proportions, and land where it is
			 * dropped.
			 *
			 * Found by sampling rather than by solving: the nearest point on
			 * an offset ellipse has no closed form worth the arithmetic, and
			 * the track is a closed convex curve with one nearest point, so a
			 * coarse sweep for its neighbourhood and a halving search inside
			 * it reach a thousandth of a degree in about a hundred distance
			 * evaluations, which is nothing on a pointer move.
			 */
			function angleNear(g, pt, d)
			{
				var dist = function(a)
				{
					var p = g.edge(a, d);

					return (p.x - pt.x) * (p.x - pt.x) +
						(p.y - pt.y) * (p.y - pt.y);
				};

				var step = Math.PI / 24;
				var best = 0;
				var bestD = Infinity;

				for (var a = 0; a < 2 * Math.PI; a += step)
				{
					var dd = dist(a);

					if (dd < bestD)
					{
						bestD = dd;
						best = a;
					}
				}

				for (var i = 0; i < 20; i++)
				{
					step /= 2;
					var lo = dist(best - step);
					var hi = dist(best + step);

					if (lo < bestD && lo <= hi)
					{
						bestD = lo;
						best -= step;
					}
					else if (hi < bestD)
					{
						bestD = hi;
						best += step;
					}
				}

				return best;
			};

			// Tenths of a degree, so a drag on a large arrow steps by less
			// than a pixel rather than by a whole degree of arc.
			function degrees(a)
			{
				var d = Math.round(a * 1800 / Math.PI) / 10 % 360;

				return (d < 0) ? d + 360 : d;
			};

			// The same step for the percentages the other handles write.
			function tenths(v)
			{
				return Math.round(v * 10) / 10;
			};

			/**
			 * How far round the sweep an angle difference is, in radians,
			 * with the wrap put where it cannot be reached by accident.
			 *
			 * An angle difference taken modulo a full turn has its seam at
			 * zero, which is the tail: drag a hair back past it and the
			 * difference reads as a whole turn rather than as nothing, so the
			 * value it drives jumps from its lowest to its highest and the
			 * handle flies to the other end of the arrow. That is one drag in
			 * two on a handle that starts at the tail.
			 *
			 * The arc leaves a gap of 2pi - limit that the sweep does not
			 * cover, and nothing is being set in there, so the seam belongs
			 * in the middle of it: the pointer then falls off whichever end
			 * of the sweep it is nearer to, and the value stays put until the
			 * pointer has crossed half the gap.
			 */
			function along(d, limit)
			{
				var gap = 2 * Math.PI - limit;
				d = d - 2 * Math.PI * Math.floor((d + gap / 2) / (2 * Math.PI));

				return Math.max(0, Math.min(limit, d));
			};

			return [
				Graph.createHandle(state, ['startAngle'], function(bounds)
				{
					var g = geo(bounds);

					return (g == null) ? null : g.edge(g.a0, g.t / 2);
				}, function(bounds, pt)
				{
					var g = geo(bounds);

					if (g != null)
					{
						// The tail handle rides the outer edge, so its track
						// is the centre ellipse pushed out half a band.
						this.state.style['startAngle'] = degrees(
							angleNear(g, pt, g.t / 2));
					}
				}, true),
				Graph.createHandle(state, ['sweep'], function(bounds)
				{
					var g = geo(bounds);

					return (g == null) ? null : g.mid(g.ae);
				}, function(bounds, pt)
				{
					var g = geo(bounds);

					if (g != null)
					{
						// Keep the direction, so the head walks round the
						// ellipse; the sign is flipped in the property row.
						// 350 degrees is the most the shape draws, so the
						// seam sits in the 10 degrees it does not: a drag
						// back past the tail shortens the sweep instead of
						// flipping it to a full turn.
						var d = Math.max(10, degrees(along(
							angleNear(g, pt, 0) - g.a0, 350 * Math.PI / 180)));
						this.state.style['sweep'] = (g.s > 0) ? d : d - 360;
					}
				}, true),
				Graph.createHandle(state, ['arrowWidth'], function(bounds)
				{
					var g = geo(bounds);

					if (g == null)
					{
						return null;
					}

					var am = g.a0 + (g.ab - g.a0) / 2;

					return g.edge(am, -g.t / 2);
				}, function(bounds, pt)
				{
					var g = geo(bounds);

					if (g != null)
					{
						// How far inside the centre line the pointer sits,
						// along the normal there, is half the band.
						var am = g.a0 + (g.ab - g.a0) / 2;
						var m = g.mid(am);
						var nv = g.normal(am);
						var inward = -((pt.x - m.x) * nv.x + (pt.y - m.y) * nv.y);
						this.state.style['arrowWidth'] = tenths(Math.max(2,
							Math.min(80, 2 * inward / g.u)));
					}
				}, true),
				Graph.createHandle(state, ['fold'], function(bounds)
				{
					var g = geo(bounds);

					if (g == null)
					{
						return null;
					}

					// On the crease, or at the tail when there is none, so a
					// fold can be dragged into a flat arrow.
					return g.mid(g.folded ? g.af : g.a0);
				}, function(bounds, pt)
				{
					var g = geo(bounds);

					if (g != null)
					{
						var d = along(g.s * (angleNear(g, pt, 0) - g.a0),
							Math.abs(g.sw));
						this.state.style['fold'] = tenths(Math.max(0,
							Math.min(90, d / Math.abs(g.sw) * 100)));
					}
				}, true),
				Graph.createHandle(state, ['headLength', 'headWidth'], function(bounds)
				{
					var g = geo(bounds);

					return (g == null) ? null : g.edge(g.ab, g.hw / 2);
				}, function(bounds, pt)
				{
					var g = geo(bounds);

					if (g != null)
					{
						// Distance outside the centre line, along the normal at
						// the head's base, is half the head's width; the angle
						// back from the tip is its length.
						var m = g.mid(g.ab);
						var nv = g.normal(g.ab);
						var out = (pt.x - m.x) * nv.x + (pt.y - m.y) * nv.y;
						this.state.style['headWidth'] = tenths(Math.max(105,
							Math.min(400, 2 * out / g.t * 100)));
						// This handle sits on the head's outer corner, half
						// the head's width out from the centre line.
						var back = along(g.s * (g.ae - angleNear(g, pt, g.hw / 2)),
							Math.abs(g.sw));
						this.state.style['headLength'] = tenths(Math.max(20,
							Math.min(400, Math.min(Math.abs(g.sw) * 0.9, back) * g.rm / g.t * 100)));
					}
				}, true)
			];
		};

		/**
		 * Two handles. The curvature one sits on the tube's crest so it can be
		 * dragged straight or bowed either way in one gesture; the width one
		 * sits on the upper wall at the left mouth. Both are driven off the
		 * shape's own geometry rather than a second copy of the arithmetic.
		 */
		function tunnelGeometry(state, bounds)
		{
			var shape = mxCellRenderer.defaultShapes['mxgraph.oliabak.tunnel'];

			return shape.prototype.getTunnelGeometry(state.style, bounds.x,
				bounds.y, bounds.width, bounds.height);
		};

		// Wrap span and curve. Wrap rides the right end of the band, curve the
		// middle, so neither can be mistaken for the other.
		Graph.handleFactory['mxgraph.oliabak.cylinderLabel'] = function(state)
		{
			return [Graph.createHandle(state, ['wrapAngle'], function(bounds)
			{
				var a = Math.max(10, Math.min(300, mxUtils.getValue(
					state.style, 'wrapAngle', 150)));

				return new mxPoint(bounds.x + bounds.width * (a / 300),
					bounds.y);
			}, function(bounds, pt)
			{
				state.style['wrapAngle'] = Math.round(Math.max(10, Math.min(300,
					(pt.x - bounds.x) / bounds.width * 300)));
			}, true), Graph.createHandle(state, ['wrapSag'], function(bounds)
			{
				var sg = Math.max(-1, Math.min(1, mxUtils.getValue(
					state.style, 'wrapSag', 0)));

				return new mxPoint(bounds.x + bounds.width / 2,
					bounds.y + bounds.height / 2 + sg * bounds.height / 2);
			}, function(bounds, pt)
			{
				state.style['wrapSag'] = Math.round(Math.max(-1, Math.min(1,
					(pt.y - bounds.y - bounds.height / 2) /
					(bounds.height / 2))) * 100) / 100;
			}, true)];
		};

		Graph.handleFactory['mxgraph.oliabak.tunnel'] = function(state)
		{
			// How far the end-face handle travels for the full range. The rim
			// distance where the tube is fat enough, a comfortable minimum
			// otherwise, so the drag never becomes hair-trigger on a thin one.
			function endTrack(g)
			{
				// The mouth is inset by half a tube-thickness times the depth,
				// so it slides along with the handle and eats part of the
				// travel. Adding the radius back cancels that, leaving about
				// eighty pixels of real movement whatever the tube's size.
				return g.thick / 2 + 80;
			};

			return [Graph.createHandle(state, ['tunnelBow'], function(bounds)
			{
				var g = tunnelGeometry(state, bounds);

				return new mxPoint(bounds.x + bounds.width / 2,
					g.cy - g.apex - g.thick / 2);
			}, function(bounds, pt)
			{
				var g = tunnelGeometry(state, bounds);

				if (g.clearance <= 0)
				{
					return;
				}

				// Undo the half-thickness the handle is drawn above the centre
				// line by, then express the result as a share of the clearance.
				var apex = g.cy - (pt.y + g.thick / 2);

				state.style['tunnelBow'] = Math.round(Math.max(-100,
					Math.min(100, apex / g.clearance * 100)));
			}), Graph.createHandle(state, ['tunnelWidth'], function(bounds)
			{
				var g = tunnelGeometry(state, bounds);

				return new mxPoint(bounds.x, g.cy - g.thick / 2);
			}, function(bounds, pt)
			{
				var thick = 2 * (bounds.y + bounds.height / 2 - pt.y);

				state.style['tunnelWidth'] = Math.round(Math.max(0.05,
					Math.min(0.9, thick / bounds.height)) * 100) / 100;
			}), Graph.createHandle(state, ['tunnelEndDepth'], function(bounds)
			{
				var g = tunnelGeometry(state, bounds);
				var f = tunnelFrame(g, 0);
				var t = endTrack(g);

				// Along the tube axis from the left mouth, heading into the
				// tube. The unit tangent is (n.y, -n.x); negating it sent the
				// handle out past the left edge instead, where it sat under
				// draw.io's own left connection arrow and could not be
				// grabbed.
				//
				// Held off the centre line as well, because the west resize
				// handle and that connection arrow both live at mid-height,
				// and at the shallowest depth the handle comes close enough to
				// the left edge to collide with them.
				var r = g.thick / 2;

				return new mxPoint(
					f.x + f.ny * t * g.endDepth - f.nx * r * 0.55,
					f.y - f.nx * t * g.endDepth - f.ny * r * 0.55);
			}, function(bounds, pt)
			{
				var g = tunnelGeometry(state, bounds);
				var f = tunnelFrame(g, 0);
				var t = endTrack(g);

				if (t <= 0)
				{
					return;
				}

				// Only the distance along the tube counts; the perpendicular
				// offset the handle is drawn at is projected away.
				var d = ((pt.x - f.x) * f.ny - (pt.y - f.y) * f.nx) / t;

				state.style['tunnelEndDepth'] = Math.round(Math.max(0.05,
					Math.min(1, d)) * 100) / 100;
			})];
		};

		Graph.handleFactory['mxgraph.oliabak.curvedPipe'] =
			Graph.handleFactory['mxgraph.oliabak.tunnel'];

		/**
		 * Band width and stage count. Stages is primarily a Format panel field,
		 * since a count is a number rather than a position, but a handle that
		 * sweeps the range makes trying a few counts quicker than typing them.
		 */
		Graph.handleFactory['mxgraph.oliabak.infinity'] = function(state)
		{
			function geo(bounds)
			{
				var shape = mxCellRenderer.defaultShapes['mxgraph.oliabak.infinity'];

				return shape.prototype.getLoopGeometry(state.style, bounds.x,
					bounds.y, bounds.width, bounds.height);
			};

			return [Graph.createHandle(state, ['bandWidth'], function(bounds)
			{
				var g = geo(bounds);

				// On the outer wall at the right-hand tip, where the band runs
				// vertically and the width reads directly off the pointer.
				return new mxPoint(g.cx + g.ax, g.cy - g.hb);
			}, function(bounds, pt)
			{
				var v = 2 * (bounds.y + bounds.height / 2 - pt.y) / bounds.height;

				state.style['bandWidth'] = Math.round(Math.max(0.06,
					Math.min(0.5, v)) * 100) / 100;
			}), Graph.createHandle(state, ['stages'], function(bounds)
			{
				var n = Math.max(4, Math.min(24, mxUtils.getValue(
					state.style, 'stages', 8)));

				return new mxPoint(bounds.x + bounds.width * (n - 4) / 20,
					bounds.y);
			}, function(bounds, pt)
			{
				state.style['stages'] = Math.max(4, Math.min(24, Math.round(
					4 + (pt.x - bounds.x) / bounds.width * 20)));
			})];
		};

		// Same contract as draw.io's own cylinder: size is the ellipse radius
		// in pixels and the handle rides the left edge, so the gesture is the
		// one people already know from cylinder2 and cylinder3.
		// Two handles, one per offset. Top face height rides the left edge and
		// is dragged down, the way the router's and the cylinder's do. Depth
		// rides the top edge and is dragged sideways, so the two gestures
		// cannot be confused for one another.
		Graph.handleFactory['mxgraph.oliabak.switch'] = function(state)
		{
			return [Graph.createHandle(state, ['size'], function(bounds)
			{
				var dy = Math.max(0, Math.min(bounds.height * 0.9, parseFloat(
					mxUtils.getValue(this.state.style, 'size',
					mxShapeOliabakSwitch.prototype.size))));

				return new mxPoint(bounds.x, bounds.y + dy);
			}, function(bounds, pt)
			{
				this.state.style['size'] = Math.round(Math.max(0,
					Math.min(bounds.height * 0.9, pt.y - bounds.y)));
			}, true), Graph.createHandle(state, ['depth'], function(bounds)
			{
				var dx = Math.max(0, Math.min(bounds.width * 0.9, parseFloat(
					mxUtils.getValue(this.state.style, 'depth',
					mxShapeOliabakSwitch.prototype.depth))));

				return new mxPoint(bounds.x + dx, bounds.y);
			}, function(bounds, pt)
			{
				this.state.style['depth'] = Math.round(Math.max(0,
					Math.min(bounds.width * 0.9, pt.x - bounds.x)));
			}, true)];
		};

		// Cap height rides the left edge and is dragged down, like the
		// switch's own top face.
		Graph.handleFactory['mxgraph.oliabak.spineSwitch'] = function(state)
		{
			return [Graph.createHandle(state, ['capSize'], function(bounds)
			{
				return new mxPoint(bounds.x, bounds.y + mxShapeOliabakSpineSwitch.prototype.
					getStack(this.state.style, bounds.width, bounds.height).split);
			}, function(bounds, pt)
			{
				var dy = mxShapeOliabakSpineSwitch.prototype.getStack(
					this.state.style, bounds.width, bounds.height).dy;
				this.state.style['capSize'] = Math.round(Math.max(0.1, Math.min(0.5,
					(pt.y - bounds.y - dy) / bounds.height)) * 100) / 100;
			}, true)];
		};

		// The stem's foot: along the run slides the stem, across it sets
		// how far the stem reaches.
		Graph.handleFactory['mxgraph.oliabak.bracketStem'] = function(state)
		{
			return [Graph.createHandle(state, ['size', 'position'], function(bounds)
			{
				var st = Math.max(0, Math.min(1, parseFloat(mxUtils.getValue(
					this.state.style, 'size',
					mxShapeOliabakBracketStem.prototype.size))));
				var pos = Math.max(0, Math.min(1, parseFloat(mxUtils.getValue(
					this.state.style, 'position',
					mxShapeOliabakBracketStem.prototype.position))));

				return new mxPoint(bounds.x + pos * bounds.width,
					bounds.y + st * bounds.height);
			}, function(bounds, pt)
			{
				this.state.style['size'] = Math.round(Math.max(0, Math.min(1,
					(pt.y - bounds.y) / bounds.height)) * 100) / 100;
				this.state.style['position'] = Math.round(Math.max(0, Math.min(1,
					(pt.x - bounds.x) / bounds.width)) * 100) / 100;
			}, true)];
		};

		/**
		 * The corner size, on a handle that sits where the top-left corner's
		 * arc has its centre, the same place draw.io puts it on its own
		 * corner-rounded rectangles.
		 */
		Graph.handleFactory['mxgraph.oliabak.cornerRect'] = function(state)
		{
			return [Graph.createHandle(state, ['size'], function(bounds)
			{
				var size = Math.max(0, Math.min(bounds.width / 2, bounds.height / 2,
					parseFloat(mxUtils.getValue(this.state.style, 'size',
						mxShapeOliabakCornerRect.prototype.size))));

				return new mxPoint(bounds.x + size, bounds.y + size);
			}, function(bounds, pt)
			{
				// The handle rides the 45 degree line out of the corner, so
				// what sets the size is how far along that line the pointer
				// has gone, not one of its coordinates on its own. Taking x
				// alone, as upstream's corner shapes do, makes the handle
				// ignore half of a diagonal drag and lag behind the pointer.
				var d = ((pt.x - bounds.x) + (pt.y - bounds.y)) / 2;

				// Tenths of a pixel: a drag is continuous rather than
				// stepping a whole pixel at a time.
				this.state.style['size'] = Math.round(10 * Math.max(0, Math.min(
					bounds.width / 2, bounds.height / 2, d))) / 10;
			}, true)];
		};

		Graph.handleFactory['mxgraph.oliabak.router'] = function(state)
		{
			return [Graph.createHandle(state, ['size'], function(bounds)
			{
				var size = Math.max(0, Math.min(bounds.height * 0.5, parseFloat(
					mxUtils.getValue(this.state.style, 'size',
					mxShapeOliabakRouter.prototype.size))));

				return new mxPoint(bounds.x, bounds.y + size);
			}, function(bounds, pt)
			{
				this.state.style['size'] = Math.round(Math.max(0,
					Math.min(bounds.height * 0.5, pt.y - bounds.y)));
			}, true)];
		};

		// The router's lid handle, plus the tag's width on its right edge,
		// dragged sideways, and its height on its bottom edge, dragged down.
		// Both are read back as shares, so a drag means the same thing after
		// the router is resized.
		Graph.handleFactory['mxgraph.oliabak.mplsRouter'] = function(state)
		{
			var proto = mxCellRenderer.defaultShapes['mxgraph.oliabak.mplsRouter'].prototype;
			var handles = Graph.handleFactory['mxgraph.oliabak.router'](state);

			handles.push(Graph.createHandle(state, ['tagWidth'], function(bounds)
			{
				var g = proto.getTagGeometry(this.state.style, bounds.width, bounds.height);

				return new mxPoint(bounds.x + g.x1, bounds.y + g.cy);
			}, function(bounds, pt)
			{
				this.state.style['tagWidth'] = Math.round(Math.max(0.2, Math.min(0.95,
					(pt.x - bounds.x - bounds.width * 0.5) * 2 / bounds.width)) * 100) / 100;
			}, true));

			handles.push(Graph.createHandle(state, ['tagHeight'], function(bounds)
			{
				var g = proto.getTagGeometry(this.state.style, bounds.width, bounds.height);

				return new mxPoint(bounds.x + g.cx, bounds.y + g.cy + g.th * 0.5);
			}, function(bounds, pt)
			{
				var g = proto.getTagGeometry(this.state.style, bounds.width, bounds.height);

				if (g.face > 0)
				{
					this.state.style['tagHeight'] = Math.round(Math.max(0.25, Math.min(0.95,
						(pt.y - bounds.y - g.cy) * 2 / g.face)) * 100) / 100;
				}
			}, true));

			return handles;
		};

		/**
		 * Band width, chevron depth and label position, on the segment itself.
		 * Everything is read back in the loop's unit space so a drag means the
		 * same thing on a stretched loop as on a square one.
		 */
		Graph.handleFactory['mxgraph.oliabak.loopSegment'] = function(state)
		{
			function geo(bounds)
			{
				var shape = mxCellRenderer.defaultShapes['mxgraph.oliabak.infinity'];

				return shape.prototype.getLoopGeometry(state.style, bounds.x,
					bounds.y, bounds.width, bounds.height);
			};

			function index(g)
			{
				return Math.max(0, Math.min(g.n - 1,
					Math.round(mxUtils.getValue(state.style, 'loopIndex', 0))));
			};

			function span(g)
			{
				var k = index(g);

				return [g.bounds[k], (k + 1 < g.n) ? g.bounds[k + 1] : g.total];
			};

			// Nearest arc length on this segment to a point, by sampling.
			function nearest(g, pt)
			{
				var sp = span(g);
				var best = sp[0], bd = Infinity;

				for (var i = 0; i <= 48; i++)
				{
					var s = sp[0] + (sp[1] - sp[0]) * i / 48;
					var q = loopPoint(g, s);
					var d = Math.pow(q[0] - pt.x, 2) + Math.pow(q[1] - pt.y, 2);

					if (d < bd) { bd = d; best = s; }
				}

				return best;
			};

			return [Graph.createHandle(state, ['bandWidth'], function(bounds)
			{
				var g = geo(bounds), sp = span(g);
				var f = loopFrame(g, (sp[0] + sp[1]) / 2);
				var hbx = g.hb * Math.min(g.sx, g.sy);

				return new mxPoint(f.x + f.nx * hbx, f.y + f.ny * hbx);
			}, function(bounds, pt)
			{
				var g = geo(bounds), sp = span(g);
				var f = loopFrame(g, (sp[0] + sp[1]) / 2);
				var d = Math.abs((pt.x - f.x) * f.nx + (pt.y - f.y) * f.ny);

				state.style['bandWidth'] = Math.round(Math.max(0.06, Math.min(0.6,
					d / Math.min(g.sx, g.sy))) * 100) / 100;
			}), Graph.createHandle(state, ['notch'], function(bounds)
			{
				var g = geo(bounds), sp = span(g);
				var tip = loopPoint(g, sp[1] + g.notch * g.hb);

				return new mxPoint(tip[0], tip[1]);
			}, function(bounds, pt)
			{
				var g = geo(bounds), sp = span(g);
				var base = loopPoint(g, sp[1]);
				var d = Math.sqrt(Math.pow(pt.x - base[0], 2) + Math.pow(pt.y - base[1], 2));

				state.style['notch'] = Math.round(Math.max(0, Math.min(2.5,
					(d / Math.min(g.sx, g.sy)) / g.hb)) * 100) / 100;
			}), Graph.createHandle(state, ['labelPos'], function(bounds)
			{
				var g = geo(bounds), sp = span(g);
				var pos = mxUtils.getValue(state.style, 'labelPos', (index(g) == 0) ? 0.24 : 0.5);
				var q = loopPoint(g, sp[0] + (sp[1] - sp[0]) * pos);

				return new mxPoint(q[0], q[1]);
			}, function(bounds, pt)
			{
				var g = geo(bounds), sp = span(g);
				var s = nearest(g, pt);

				state.style['labelPos'] = Math.round(Math.max(0.05, Math.min(0.95,
					(s - sp[0]) / (sp[1] - sp[0]))) * 100) / 100;
			})];
		};
		/**
		 * Sweep, ring width and chevron depth. All three are read back off the
		 * pointer's angle or radius about the ring's centre, so a drag follows
		 * the mouse round the circle instead of tracking one axis.
		 */
		Graph.handleFactory['mxgraph.oliabak.arcChevron'] = function(state)
		{
			function geo(bounds)
			{
				var shape = mxCellRenderer.defaultShapes['mxgraph.oliabak.arcChevron'];

				return shape.prototype.getArcGeometry(state.style, bounds.x,
					bounds.y, bounds.width, bounds.height);
			};

			// Angle of pt about the ring centre, unwrapped to sit within half a
			// turn of 'near' so a drag past the 180 degree seam does not jump.
			function angleAt(g, pt, near)
			{
				var a = Math.atan2(pt.y - g.cy, pt.x - g.cx);

				while (a - near > Math.PI) { a -= 2 * Math.PI; }
				while (near - a > Math.PI) { a += 2 * Math.PI; }

				return a;
			};

			return [Graph.createHandle(state, ['sweep'], function(bounds)
			{
				var g = geo(bounds);

				return new mxPoint(g.cx + Math.cos(g.a1) * g.ro,
					g.cy + Math.sin(g.a1) * g.ro);
			}, function(bounds, pt)
			{
				var g = geo(bounds);
				var a = angleAt(g, pt, g.a1);

				state.style['sweep'] = Math.round(Math.max(2, Math.min(355,
					(a - g.a0) * 180 / Math.PI)));
			}), Graph.createHandle(state, ['ringWidth'], function(bounds)
			{
				var g = geo(bounds);
				var am = (g.a0 + g.a1) / 2;

				return new mxPoint(g.cx + Math.cos(am) * g.ri,
					g.cy + Math.sin(am) * g.ri);
			}, function(bounds, pt)
			{
				var g = geo(bounds);
				var d = Math.sqrt(Math.pow(pt.x - g.cx, 2) + Math.pow(pt.y - g.cy, 2));

				state.style['ringWidth'] = Math.round(Math.max(0.05,
					Math.min(0.95, 1 - d / g.ro)) * 100) / 100;
			}), Graph.createHandle(state, ['notch'], function(bounds)
			{
				var g = geo(bounds);
				var rm = (g.ri + g.ro) / 2;

				return new mxPoint(g.cx + Math.cos(g.a1 + g.notch) * rm,
					g.cy + Math.sin(g.a1 + g.notch) * rm);
			}, function(bounds, pt)
			{
				var g = geo(bounds);
				var a = angleAt(g, pt, g.a1 + g.notch);

				state.style['notch'] = Math.round(Math.max(-45, Math.min(45,
					(a - g.a1) * 180 / Math.PI)));
			})];
		};
	}
})();
