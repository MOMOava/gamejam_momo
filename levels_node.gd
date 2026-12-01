extends Node

# Loads levels.json once and exposes it as LEVELS for game.gd.

var LEVELS: Array = []

func _ready() -> void:
	var f: FileAccess = FileAccess.open("res://levels.json", FileAccess.READ)
	if f == null:
		push_error("cannot open res://levels.json")
		return
	var json := JSON.new()
	if json.parse(f.get_as_text()) != OK:
		push_error("levels.json parse error: " + json.get_error_message())
		return
	LEVELS = json.data
	if LEVELS.is_empty():
		push_error("levels.json is empty")
