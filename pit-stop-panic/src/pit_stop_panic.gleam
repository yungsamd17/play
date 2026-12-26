//// Pit Stop Panic game logic.
////
//// Gleam owns the whole state machine: screens, the 90 second shift,
//// car arrivals, the task sequence for each stop, the sweeping timing
//// marker, judging taps, combo/score, escalation and results.
//// The JavaScript shell only draws what `view_json` describes, plays
//// sounds for `event` changes, and forwards input as messages.

import gleam/float
import gleam/int
import gleam/list
import gleam/string

pub type Screen {
  Title
  Countdown
  Playing
  Results
}

pub type Phase {
  Arriving
  Working
  Launching
}

pub type State {
  State(
    screen: Screen,
    paused: Bool,
    menu_sel: Int,
    // Shift
    time_left: Float,
    score: Int,
    combo: Int,
    best_combo: Int,
    cars_done: Int,
    perfects: Int,
    goods: Int,
    misses: Int,
    fastest_stop: Float,
    best_score: Int,
    best_fastest: Float,
    new_best: Bool,
    // Current car / stop
    car_number: Int,
    phase: Phase,
    phase_t: Float,
    tasks: List(String),
    task_idx: Int,
    stop_time: Float,
    // Timing marker
    marker: Float,
    marker_dir: Float,
    zone_center: Float,
    // Presentation hints for the shell
    judge: String,
    judge_t: Float,
    countdown_t: Float,
    event: String,
    event_id: Int,
    shake: Float,
    seed: Int,
  )
}

pub const shift_seconds = 90.0

const countdown_seconds = 2.1

const arrive_seconds = 0.9

const launch_seconds = 0.8

const miss_time_penalty = 2.0

pub fn new_game(seed: Int, best_score: Int, best_fastest: Float) -> State {
  State(
    screen: Title,
    paused: False,
    menu_sel: 0,
    time_left: shift_seconds,
    score: 0,
    combo: 0,
    best_combo: 0,
    cars_done: 0,
    perfects: 0,
    goods: 0,
    misses: 0,
    fastest_stop: 0.0,
    best_score: best_score,
    best_fastest: best_fastest,
    new_best: False,
    car_number: 1,
    phase: Arriving,
    phase_t: 0.0,
    tasks: tasks_for_car(1),
    task_idx: 0,
    stop_time: 0.0,
    marker: 0.0,
    marker_dir: 1.0,
    zone_center: 0.5,
    judge: "",
    judge_t: 0.0,
    countdown_t: countdown_seconds,
    event: "",
    event_id: 0,
    shake: 0.0,
    seed: normalise_seed(seed),
  )
}

fn normalise_seed(seed: Int) -> Int {
  let s = int.absolute_value(seed) % 2_147_483_646
  case s {
    0 -> 12_345
    _ -> s
  }
}

/// Park-Miller generator; deterministic for tests and bots.
fn next_random(state: State) -> #(State, Float) {
  let seed = { state.seed * 48_271 } % 2_147_483_647
  #(State(..state, seed: seed), int.to_float(seed) /. 2_147_483_647.0)
}

pub fn tasks_for_car(car: Int) -> List(String) {
  case car <= 2 {
    True -> ["JACK UP", "WHEELS", "FUEL UP", "DROP + GO"]
    False -> ["JACK UP", "FRONT WHEELS", "REAR WHEELS", "FUEL UP", "DROP + GO"]
  }
}

/// Marker sweep speed in full-bar widths per second. Escalates per car.
pub fn marker_speed(car: Int) -> Float {
  0.62 +. int.to_float(int.min(car - 1, 10)) *. 0.045
}

pub fn perfect_half(car: Int) -> Float {
  float.max(0.026, 0.048 -. int.to_float(car - 1) *. 0.0022)
}

pub fn good_half(car: Int) -> Float {
  float.max(0.085, 0.135 -. int.to_float(car - 1) *. 0.005)
}

pub fn multiplier(combo: Int) -> Int {
  int.min(1 + combo / 6, 4)
}

fn emit(state: State, event: String) -> State {
  State(..state, event: event, event_id: state.event_id + 1)
}

fn start_shift(state: State) -> State {
  let fresh =
    State(
      ..state,
      screen: Countdown,
      paused: False,
      menu_sel: 0,
      time_left: shift_seconds,
      score: 0,
      combo: 0,
      best_combo: 0,
      cars_done: 0,
      perfects: 0,
      goods: 0,
      misses: 0,
      fastest_stop: 0.0,
      new_best: False,
      car_number: 1,
      countdown_t: countdown_seconds,
      judge: "",
      judge_t: 0.0,
    )
  emit(fresh, "count")
}

fn to_title(state: State) -> State {
  emit(
    State(..state, screen: Title, paused: False, menu_sel: 0, judge: ""),
    "click",
  )
}

fn begin_car(state: State) -> State {
  State(
    ..state,
    phase: Arriving,
    phase_t: 0.0,
    tasks: tasks_for_car(state.car_number),
    task_idx: 0,
    stop_time: 0.0,
    marker: 0.0,
    marker_dir: 1.0,
  )
}

fn roll_zone(state: State) -> State {
  let #(state, r) = next_random(state)
  State(..state, zone_center: 0.32 +. r *. 0.36, marker: 0.0, marker_dir: 1.0)
}

fn finish_shift(state: State) -> State {
  let new_best = state.score > state.best_score
  emit(
    State(
      ..state,
      screen: Results,
      paused: False,
      menu_sel: 0,
      time_left: 0.0,
      new_best: new_best,
      best_score: int.max(state.best_score, state.score),
      best_fastest: case state.fastest_stop {
        0.0 -> state.best_fastest
        f ->
          case state.best_fastest {
            0.0 -> f
            b -> float.min(b, f)
          }
      },
    ),
    "results",
  )
}

/// Judge one tap on the timing bar. The task always completes; a miss
/// costs shift time and the combo instead of forcing a retry.
fn judge_tap(state: State) -> State {
  let dist = float.absolute_value(state.marker -. state.zone_center)
  let task = current_task(state)
  let #(state, event) = case dist <=. perfect_half(state.car_number) {
    True -> {
      let combo = state.combo + 1
      let points = 100 * multiplier(combo)
      #(
        State(
          ..state,
          score: state.score + points,
          combo: combo,
          best_combo: int.max(state.best_combo, combo),
          perfects: state.perfects + 1,
          judge: "PERFECT",
        ),
        "perfect",
      )
    }
    False ->
      case dist <=. good_half(state.car_number) {
        True -> #(
          State(
            ..state,
            score: state.score + 40 * multiplier(state.combo),
            goods: state.goods + 1,
            judge: "GOOD",
          ),
          "good",
        )
        False -> #(
          State(
            ..state,
            combo: 0,
            misses: state.misses + 1,
            time_left: state.time_left -. miss_time_penalty,
            judge: "MISS",
            shake: 1.0,
          ),
          "miss",
        )
      }
  }
  let state = emit(State(..state, judge_t: 0.85), event)
  // Task flavour sound rides along on a successful final task.
  let _ = task
  case state.task_idx + 1 >= list.length(state.tasks) {
    False -> roll_zone(State(..state, task_idx: state.task_idx + 1))
    True -> complete_stop(state)
  }
}

fn complete_stop(state: State) -> State {
  let stop = state.stop_time
  let bonus = int.max(0, 300 - float.round(stop *. 30.0))
  let fastest = case state.fastest_stop {
    0.0 -> stop
    f -> float.min(f, stop)
  }
  emit(
    State(
      ..state,
      score: state.score + 150 + bonus,
      cars_done: state.cars_done + 1,
      fastest_stop: fastest,
      phase: Launching,
      phase_t: 0.0,
    ),
    "launch",
  )
}

pub fn current_task(state: State) -> String {
  case list.drop(state.tasks, state.task_idx) {
    [task, ..] -> task
    [] -> ""
  }
}

/// Input messages from the shell. Strings keep the FFI boundary simple;
/// everything inside stays typed.
pub fn update(state: State, msg: String) -> State {
  case msg {
    "tap" -> tap(state)
    "confirm" -> confirm(state)
    "choose0" -> choose(state, 0)
    "choose1" -> choose(state, 1)
    "menu_next" -> move_menu(state, 1)
    "menu_prev" -> move_menu(state, -1)
    "pause" -> toggle_pause(state)
    "start" ->
      case state.screen {
        Title | Results -> start_shift(state)
        _ -> state
      }
    "to_title" -> to_title(state)
    _ -> state
  }
}

fn tap(state: State) -> State {
  case state.screen, state.paused {
    Title, _ -> start_shift(state)
    Playing, False ->
      case state.phase {
        Working -> judge_tap(state)
        _ -> state
      }
    _, _ -> state
  }
}

fn menu_items(state: State) -> Int {
  case state.screen, state.paused {
    Title, _ -> 1
    _, True -> 2
    Results, _ -> 2
    _, _ -> 1
  }
}

fn move_menu(state: State, dir: Int) -> State {
  let items = menu_items(state)
  let sel = { state.menu_sel + dir + items } % items
  emit(State(..state, menu_sel: sel), "click")
}

fn choose(state: State, sel: Int) -> State {
  confirm(State(..state, menu_sel: sel))
}

fn confirm(state: State) -> State {
  case state.screen, state.paused {
    Title, _ -> start_shift(state)
    _, True ->
      case state.menu_sel {
        0 -> emit(State(..state, paused: False), "click")
        _ -> to_title(state)
      }
    Results, _ ->
      case state.menu_sel {
        0 -> start_shift(state)
        _ -> to_title(state)
      }
    Playing, False -> tap(state)
    _, _ -> state
  }
}

fn toggle_pause(state: State) -> State {
  case state.screen {
    Playing | Countdown ->
      emit(State(..state, paused: !state.paused, menu_sel: 0), "click")
    _ -> state
  }
}

pub fn tick(state: State, dt: Float) -> State {
  let dt = float.min(dt, 0.05)
  let state =
    State(
      ..state,
      judge_t: float.max(0.0, state.judge_t -. dt),
      shake: float.max(0.0, state.shake -. dt *. 3.0),
    )
  case state.screen, state.paused {
    _, True -> state
    Countdown, False -> {
      let before = float.ceiling(state.countdown_t /. 0.7)
      let t = state.countdown_t -. dt
      case t <=. 0.0 {
        True ->
          emit(
            begin_car(State(..state, screen: Playing, countdown_t: 0.0)),
            "go",
          )
        False -> {
          let state = State(..state, countdown_t: t)
          case float.ceiling(t /. 0.7) <. before {
            True -> emit(state, "count")
            False -> state
          }
        }
      }
    }
    Playing, False -> tick_playing(state, dt)
    _, _ -> state
  }
}

fn tick_playing(state: State, dt: Float) -> State {
  let state = State(..state, time_left: state.time_left -. dt)
  case state.time_left <=. 0.0 {
    True -> finish_shift(state)
    False ->
      case state.phase {
        Arriving -> {
          let t = state.phase_t +. dt
          case t >=. arrive_seconds {
            True ->
              emit(
                roll_zone(State(
                  ..state,
                  phase: Working,
                  phase_t: 0.0,
                  stop_time: 0.0,
                )),
                "arrive",
              )
            False -> State(..state, phase_t: t)
          }
        }
        Working -> {
          let speed = marker_speed(state.car_number)
          let marker = state.marker +. state.marker_dir *. speed *. dt
          let #(marker, dir) = case marker {
            m if m >=. 1.0 -> #(2.0 -. m, -1.0)
            m if m <=. 0.0 -> #(0.0 -. m, 1.0)
            m -> #(m, state.marker_dir)
          }
          State(
            ..state,
            marker: marker,
            marker_dir: dir,
            stop_time: state.stop_time +. dt,
          )
        }
        Launching -> {
          let t = state.phase_t +. dt
          case t >=. launch_seconds {
            True ->
              begin_car(State(..state, car_number: state.car_number + 1))
            False -> State(..state, phase_t: t)
          }
        }
      }
  }
}

// --- View model for the shell -------------------------------------------

fn screen_name(screen: Screen) -> String {
  case screen {
    Title -> "title"
    Countdown -> "countdown"
    Playing -> "playing"
    Results -> "results"
  }
}

fn phase_name(phase: Phase) -> String {
  case phase {
    Arriving -> "arriving"
    Working -> "working"
    Launching -> "launching"
  }
}

fn ease_out(t: Float) -> Float {
  1.0 -. { 1.0 -. t } *. { 1.0 -. t }
}

/// Horizontal car offset: -1.25 off-screen left, 0 in the box, +1.5 gone.
fn car_offset(state: State) -> Float {
  case state.phase {
    Arriving -> -1.25 +. 1.25 *. ease_out(state.phase_t /. arrive_seconds)
    Working -> 0.0
    Launching -> {
      let t = state.phase_t /. launch_seconds
      1.5 *. t *. t
    }
  }
}

fn jack_amount(state: State) -> Float {
  case state.phase, state.task_idx {
    Working, 0 -> 0.0
    Working, _ -> 1.0
    Launching, _ -> 0.0
    _, _ -> 0.0
  }
}

fn wheels_off(state: State) -> Bool {
  state.phase == Working && string.contains(current_task(state), "WHEELS")
}

fn fuel_amount(state: State) -> Float {
  let task = current_task(state)
  case state.phase {
    Launching -> 1.0
    Working ->
      case task {
        "FUEL UP" -> 0.45
        "DROP + GO" -> 1.0
        _ -> 0.12
      }
    _ -> 0.12
  }
}

fn countdown_number(state: State) -> Int {
  int.min(3, float.round(float.ceiling(state.countdown_t /. 0.7)))
}

fn b(value: Bool) -> String {
  case value {
    True -> "1"
    False -> "0"
  }
}

fn f(value: Float) -> String {
  float.to_string(value)
}

fn i(value: Int) -> String {
  int.to_string(value)
}

/// Everything the shell needs to draw one frame, as JSON.
pub fn view_json(state: State) -> String {
  let fields = [
    "\"screen\":\"" <> screen_name(state.screen) <> "\"",
    "\"paused\":" <> b(state.paused),
    "\"menuSel\":" <> i(state.menu_sel),
    "\"timeLeft\":" <> f(float.max(0.0, state.time_left)),
    "\"shiftSeconds\":" <> f(shift_seconds),
    "\"score\":" <> i(state.score),
    "\"combo\":" <> i(state.combo),
    "\"mult\":" <> i(multiplier(state.combo)),
    "\"bestCombo\":" <> i(state.best_combo),
    "\"carsDone\":" <> i(state.cars_done),
    "\"perfects\":" <> i(state.perfects),
    "\"goods\":" <> i(state.goods),
    "\"misses\":" <> i(state.misses),
    "\"fastestStop\":" <> f(state.fastest_stop),
    "\"bestScore\":" <> i(state.best_score),
    "\"bestFastest\":" <> f(state.best_fastest),
    "\"newBest\":" <> b(state.new_best),
    "\"carNumber\":" <> i(state.car_number),
    "\"carDisplayNumber\":" <> i({ state.car_number * 7 } % 20 + 1),
    "\"carColor\":" <> i({ state.car_number - 1 } % 6),
    "\"phase\":\"" <> phase_name(state.phase) <> "\"",
    "\"phaseT\":" <> f(state.phase_t),
    "\"carOffset\":" <> f(car_offset(state)),
    "\"task\":\"" <> current_task(state) <> "\"",
    "\"taskIdx\":" <> i(state.task_idx),
    "\"taskCount\":" <> i(list.length(state.tasks)),
    "\"stopTime\":" <> f(state.stop_time),
    "\"marker\":" <> f(state.marker),
    "\"zoneCenter\":" <> f(state.zone_center),
    "\"perfectHalf\":" <> f(perfect_half(state.car_number)),
    "\"goodHalf\":" <> f(good_half(state.car_number)),
    "\"jack\":" <> f(jack_amount(state)),
    "\"wheelsOff\":" <> b(wheels_off(state)),
    "\"fuel\":" <> f(fuel_amount(state)),
    "\"judge\":\"" <> state.judge <> "\"",
    "\"judgeT\":" <> f(state.judge_t),
    "\"countdown\":" <> i(countdown_number(state)),
    "\"shake\":" <> f(state.shake),
    "\"event\":\"" <> state.event <> "\"",
    "\"eventId\":" <> i(state.event_id),
  ]
  "{" <> string.join(fields, ",") <> "}"
}
