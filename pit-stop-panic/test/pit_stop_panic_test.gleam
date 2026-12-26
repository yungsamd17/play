import gleam/list
import gleeunit
import gleeunit/should
import pit_stop_panic.{
  type State, Arriving, Countdown, Launching, Playing, Results, State, Title,
  Working,
}

pub fn main() {
  gleeunit.main()
}

fn fresh() -> State {
  pit_stop_panic.new_game(42, 0, 0.0)
}

/// Drive a state into the Working phase of the first car.
fn working() -> State {
  let state = pit_stop_panic.update(fresh(), "start")
  state.screen |> should.equal(Countdown)
  let state = tick_until(state, fn(s) { s.screen == Playing })
  tick_until(state, fn(s) { s.phase == Working })
}

fn tick_until(state: State, done: fn(State) -> Bool) -> State {
  case done(state) {
    True -> state
    False -> tick_until(pit_stop_panic.tick(state, 0.05), done)
  }
}

fn tap_at(state: State, marker: Float) -> State {
  pit_stop_panic.update(State(..state, marker: marker), "tap")
}

pub fn task_sequence_escalates_test() {
  pit_stop_panic.tasks_for_car(1) |> list.length |> should.equal(4)
  pit_stop_panic.tasks_for_car(3) |> list.length |> should.equal(5)
  should.be_true(
    pit_stop_panic.marker_speed(5) >. pit_stop_panic.marker_speed(1),
  )
  should.be_true(
    pit_stop_panic.perfect_half(6) <. pit_stop_panic.perfect_half(1),
  )
}

pub fn perfect_tap_scores_and_builds_combo_test() {
  let state = working()
  let state = tap_at(state, state.zone_center)
  state.judge |> should.equal("PERFECT")
  state.combo |> should.equal(1)
  state.perfects |> should.equal(1)
  state.score |> should.equal(100)
  state.task_idx |> should.equal(1)
}

pub fn good_tap_scores_less_test() {
  let state = working()
  let marker = state.zone_center +. pit_stop_panic.perfect_half(1) +. 0.03
  let state = tap_at(state, marker)
  state.judge |> should.equal("GOOD")
  state.score |> should.equal(40)
}

pub fn miss_costs_time_and_combo_test() {
  let state = working()
  let state = tap_at(state, state.zone_center)
  let before = state.time_left
  let state = tap_at(state, 0.0)
  // Zone centre is always >= 0.32, so marker 0 is a clear miss.
  state.judge |> should.equal("MISS")
  state.combo |> should.equal(0)
  state.misses |> should.equal(1)
  should.be_true(state.time_left <. before -. 1.9)
}

pub fn full_stop_launches_car_test() {
  let state = pit_stop_panic.tick(working(), 0.05)
  let state =
    list.fold([1, 2, 3, 4], state, fn(s, _) { tap_at(s, s.zone_center) })
  state.phase |> should.equal(Launching)
  state.cars_done |> should.equal(1)
  should.be_true(state.fastest_stop >. 0.0)
  // Completion bonus on top of four perfects.
  should.be_true(state.score > 400)
  let state = tick_until(state, fn(s) { s.phase == Arriving })
  state.car_number |> should.equal(2)
}

pub fn shift_end_goes_to_results_test() {
  let state = working()
  let state = State(..state, time_left: 0.04)
  let state = pit_stop_panic.tick(state, 0.05)
  state.screen |> should.equal(Results)
}

pub fn pause_freezes_and_resumes_test() {
  let state = working()
  let state = pit_stop_panic.update(state, "pause")
  state.paused |> should.be_true
  let frozen = pit_stop_panic.tick(state, 0.05)
  frozen.time_left |> should.equal(state.time_left)
  let state = pit_stop_panic.update(state, "confirm")
  state.paused |> should.be_false
  state.screen |> should.equal(Playing)
}

pub fn pause_menu_can_return_to_title_test() {
  let state = working()
  let state = pit_stop_panic.update(state, "pause")
  let state = pit_stop_panic.update(state, "menu_next")
  let state = pit_stop_panic.update(state, "confirm")
  state.screen |> should.equal(Title)
}

pub fn results_play_again_restarts_test() {
  let state = working()
  let state = pit_stop_panic.tick(State(..state, time_left: 0.01), 0.05)
  state.screen |> should.equal(Results)
  let state = pit_stop_panic.update(state, "confirm")
  state.screen |> should.equal(Countdown)
  state.score |> should.equal(0)
}

pub fn view_json_is_well_formed_test() {
  let json = pit_stop_panic.view_json(working())
  should.be_true(json != "")
}
