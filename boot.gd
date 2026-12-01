extends Node

func _ready() -> void:
	call_deferred("_boot")

func _boot() -> void:
	var inst: Node = load("res://levels_node.tscn").instantiate()
	inst.name = "Levels"
	get_tree().root.add_child(inst)
	get_tree().change_scene_to_file("res://game.tscn")
