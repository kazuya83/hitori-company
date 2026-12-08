// Windows のリリース版でコンソール窓を出さない
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    agent_office_lib::run()
}
