extends Node2D

# TURN graybox.
# One verb: turn the room 90 degrees clockwise. The room moves around you.
#
# Rules (mirrored in sim.mjs / verify_levels.mjs):
#   - Only cells inside the square `rot` block rotate. The border never moves.
#   - The player does NOT rotate; the walls do.
#   - A turn is refused if a wall would land on the player's cell.
#   - Win by standing on the goal cell.
#
# Keys: arrows / WASD = walk one cell, Q = turn, R = restart, Enter = next level.

const W := 960
const H := 720

var levels: Array = []
var level_index := 0
var grid: Array = []          # grid[y][x]: 1 = wall, 0 = floor, 2 = goal
var rot := [1, 1, 9, 9]
var player := Vector2i(5, 5)
var goal := Vector2i(10, 5)
var turns_taken := 0
var steps_taken := 0
var state := "playing"
var win_timer := 0.0
var message := ""
var hint := ""
var level_name := ""
var cell := 56.0
var origin := Vector2.ZERO
var refused := 0.0            # brief red flash when a turn is blocked

# Audio (same assets as the web build, see assets/audio/).
var sfx_click: AudioStreamPlayer
var sfx_win: AudioStreamPlayer
var music: AudioStreamPlayer

func _ready() -> void:
	levels = get_node("/root/Levels").LEVELS
	if levels.is_empty():
		push_error("levels.json did not load")
		return
	_setup_audio()
	load_level(0)

func _setup_audio() -> void:
	music = AudioStreamPlayer.new()
	var bgm: AudioStreamMP3 = load("res://assets/audio/bgm.mp3")
	if bgm:
		bgm.loop = true
		music.stream = bgm
		music.volume_db = -9.0
		add_child(music)
		music.play()
	sfx_click = AudioStreamPlayer.new()
	sfx_click.stream = load("res://assets/audio/click.mp3")
	sfx_click.volume_db = -4.0
	add_child(sfx_click)
	sfx_win = AudioStreamPlayer.new()
	sfx_win.stream = load("res://assets/audio/win.mp3")
	sfx_win.volume_db = -3.0
	add_child(sfx_win)

func load_level(idx: int) -> void:
	level_index = idx
	var d: Dictionary = levels[idx]
	level_name = String(d.get("name", "level"))
	hint = String(d.get("hint", ""))
	var r = d.get("rot", [1, 1, 9, 9])
	rot = [int(r[0]), int(r[1]), int(r[2]), int(r[3])]
	var rows: Array = d["grid"]
	grid = []
	for row in rows:
		var line: String = String(row)
		var rr: Array = []
		for i in range(line.length()):
			var ch := line.substr(i, 1)
			match ch:
				"#": rr.append(1)
				"G":
					rr.append(2)
					goal = Vector2i(i, grid.size())
				"P":
					rr.append(0)
					player = Vector2i(i, grid.size())
				_: rr.append(0)
		grid.append(rr)
	turns_taken = 0
	steps_taken = 0
	state = "playing"
	win_timer = 0.0
	message = ""
	refused = 0.0
	layout()
	queue_redraw()

func layout() -> void:
	var gh := grid.size()
	var gw := grid[0].size()
	cell = min(float(W - 80) / float(gw), float(H - 200) / float(gh))
	cell = min(cell, 64.0)
	origin = Vector2((W - gw * cell) / 2.0, (H - gh * cell) / 2.0 + 20.0)

func in_bounds(p: Vector2i) -> bool:
	return p.y >= 0 and p.y < grid.size() and p.x >= 0 and p.x < grid[0].size()

func is_wall(p: Vector2i) -> bool:
	return not in_bounds(p) or grid[p.y][p.x] == 1

# Rotate the `rot` block. dir=1 (clockwise): (x,y) -> (rx+rw-1-(y-ry), ry+(x-rx)).
# dir=-1 (counter-clockwise): (x,y) -> (rx+(y-ry), ry+rw-1-(x-rx)).
func rotate_grid(dir: int = 1) -> Array:
	var rx: int = rot[0]
	var ry: int = rot[1]
	var rw: int = rot[2]
	var out: Array = []
	for y in range(grid.size()):
		out.append(grid[y].duplicate())
	for i in range(rw):
		for j in range(rw):
			if dir == -1:
				out[ry + j][rx + i] = grid[ry + i][rx + (rw - 1 - j)]
			else:
				out[ry + i][rx + (rw - 1 - j)] = grid[ry + j][rx + i]
	return out

func rotate_point(p: Vector2i, dir: int = 1) -> Vector2i:
	var rx: int = rot[0]
	var ry: int = rot[1]
	var rw: int = rot[2]
	if p.x < rx or p.x > rx + rw - 1 or p.y < ry or p.y > ry + rw - 1:
		return p
	if dir == -1:
		return Vector2i(rx + (p.y - ry), ry + (rw - 1 - (p.x - rx)))
	return Vector2i(rx + (rw - 1 - (p.y - ry)), ry + (p.x - rx))

func try_turn(dir: int = 1) -> void:
	if state != "playing":
		return
	var next: Array = rotate_grid(dir)
	var nx: int = player.x
	var ny: int = player.y
	# A turn is refused if a wall would end up on the player's cell.
	if next[ny][nx] == 1:
		refused = 0.25
		queue_redraw()
		return
	grid = next
	goal = rotate_point(goal, dir)
	turns_taken += 1
	sfx_click.play()
	queue_redraw()
	check_win()

func try_move(dx: int, dy: int) -> void:
	if state != "playing":
		return
	var dest := player + Vector2i(dx, dy)
	if is_wall(dest):
		return
	player = dest
	steps_taken += 1
	sfx_click.play()
	queue_redraw()
	check_win()

func check_win() -> void:
	if player == goal:
		state = "won"
		win_timer = 0.0
		sfx_win.play()
		message = "CLEAR  -  %d turn(s), %d step(s)" % [turns_taken, steps_taken]

func advance() -> void:
	sfx_click.play()
	if level_index + 1 < levels.size():
		load_level(level_index + 1)
	else:
		state = "done"
		message = "ALL CLEAR  -  %d levels" % levels.size()
		queue_redraw()

func jump_level(delta_idx: int) -> void:
	var target: int = clampi(level_index + delta_idx, 0, levels.size() - 1)
	if target != level_index:
		sfx_click.play()
	load_level(target)

func _input(event: InputEvent) -> void:
	if not (event is InputEventKey) or not event.pressed or event.echo:
		return
	var k: int = event.keycode
	# level switching works in every state, so a hard level never traps you
	if k == KEY_BRACKETRIGHT:
		jump_level(1)
		return
	if k == KEY_BRACKETLEFT:
		jump_level(-1)
		return
	if state == "won" or state == "done":
		if k == KEY_ENTER or k == KEY_SPACE:
			advance()
		if k == KEY_R:
			sfx_click.play()
			load_level(0 if state == "done" else level_index)
		return
	match k:
		KEY_LEFT, KEY_A: try_move(-1, 0)
		KEY_RIGHT, KEY_D: try_move(1, 0)
		KEY_UP, KEY_W: try_move(0, -1)
		KEY_DOWN, KEY_S: try_move(0, 1)
		KEY_Q: try_turn(1)
		KEY_E: try_turn(-1)
		KEY_R:
			sfx_click.play()
			load_level(level_index)

func _process(delta: float) -> void:
	if refused > 0.0:
		refused = max(0.0, refused - delta)
		queue_redraw()
	if state == "won":
		win_timer += delta
		if win_timer > 1.6:
			advance()

func _draw() -> void:
	draw_rect(Rect2(0, 0, W, H), Color(0.07, 0.09, 0.14))
	var font: Font = ThemeDB.fallback_font

	# board
	for y in range(grid.size()):
		for x in range(grid[0].size()):
			var r := Rect2(origin + Vector2(x, y) * cell, Vector2(cell - 2, cell - 2))
			var c: Color
			match grid[y][x]:
				1: c = Color(0.26, 0.30, 0.38)
				2: c = Color(0.98, 0.80, 0.22)
				_: c = Color(0.15, 0.18, 0.25)
			draw_rect(r, c)

	# outline the rotating block so the player can see what will move
	var rr := Rect2(origin + Vector2(rot[0], rot[1]) * cell, Vector2(rot[2], rot[3]) * cell)
	draw_rect(rr, Color(0.35, 0.75, 1.0, 0.9), false, 3.0)

	# goal marker
	var gc := origin + (Vector2(goal.x, goal.y) + Vector2(0.5, 0.5)) * cell
	draw_circle(gc, cell * 0.18, Color(0.1, 0.1, 0.1, 0.5))

	# player
	var pc := origin + (Vector2(player.x, player.y) + Vector2(0.5, 0.5)) * cell
	var pcol := Color(1.0, 0.35, 0.42)
	if refused > 0.0:
		pcol = Color(1.0, 0.85, 0.3)
	draw_circle(pc, cell * 0.32, pcol)
	# a small notch showing the player does NOT rotate
	draw_line(pc, pc + Vector2(0, -cell * 0.28), Color(0.1, 0.1, 0.1), 3.0)

	# hud
	draw_string(font, Vector2(32, 46), level_name, HORIZONTAL_ALIGNMENT_LEFT, -1, 30, Color.WHITE)
	draw_string(font, Vector2(32, 80), hint, HORIZONTAL_ALIGNMENT_LEFT, -1, 19, Color(0.78, 0.84, 0.95))
	draw_string(font, Vector2(32, H - 56), "WALK: arrows / WASD     TURN: Q     RESTART: R     LEVEL: [ ]", HORIZONTAL_ALIGNMENT_LEFT, -1, 18, Color(0.68, 0.74, 0.86))
	draw_string(font, Vector2(32, H - 28), "turns %d    steps %d    level %d/%d" % [turns_taken, steps_taken, level_index + 1, levels.size()], HORIZONTAL_ALIGNMENT_LEFT, -1, 18, Color(0.68, 0.74, 0.86))

	if refused > 0.0:
		draw_string(font, Vector2(W / 2 - 130, H - 90), "can't turn - wall in the way", HORIZONTAL_ALIGNMENT_LEFT, -1, 18, Color(1.0, 0.75, 0.3))

	if state == "won" or state == "done":
		draw_rect(Rect2(W / 2 - 260, H / 2 - 60, 520, 120), Color(0, 0, 0, 0.78))
		draw_string(font, Vector2(W / 2 - 230, H / 2 + 2), message, HORIZONTAL_ALIGNMENT_LEFT, -1, 28, Color.WHITE)
		draw_string(font, Vector2(W / 2 - 230, H / 2 + 36), "ENTER to continue", HORIZONTAL_ALIGNMENT_LEFT, -1, 18, Color(0.8, 0.85, 0.95))
		if state == "won":
			draw_string(font, Vector2(W / 2 - 230, H / 2 + 56), "minimum %d turn(s)" % int(levels[level_index].get("turns", 0)), HORIZONTAL_ALIGNMENT_LEFT, -1, 14, Color(0.6, 0.68, 0.8))
