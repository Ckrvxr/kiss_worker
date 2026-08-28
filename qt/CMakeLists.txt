cmake_minimum_required(VERSION 3.21)

project(kiss_worker_qt LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_AUTOMOC ON)

find_package(Qt6 REQUIRED COMPONENTS Core Test Widgets WebChannel WebEngineWidgets)

find_file(QT_WEBCHANNEL_JS qwebchannel.js
  PATHS "${Qt6_DIR}/../../../share/qt6/webchannel"
  REQUIRED
)
configure_file("${QT_WEBCHANNEL_JS}" "${CMAKE_CURRENT_BINARY_DIR}/qwebchannel.js" COPYONLY)
set_source_files_properties("${CMAKE_CURRENT_BINARY_DIR}/qwebchannel.js"
  PROPERTIES QT_RESOURCE_ALIAS "qwebchannel.js"
)

enable_testing()

add_library(kiss_pi_bridge STATIC
  src/Jsonc.cpp
  src/Jsonc.h
  src/JsonLineParser.cpp
  src/JsonLineParser.h
  src/PiProcess.cpp
  src/PiProcess.h
  src/AgentBridge.cpp
  src/AgentBridge.h
  src/StoragePaths.cpp
  src/StoragePaths.h
)
target_link_libraries(kiss_pi_bridge PUBLIC Qt6::Core Qt6::Widgets)
target_include_directories(kiss_pi_bridge PUBLIC src)

add_executable(kiss_worker_qt
  src/main.cpp
)
qt_add_resources(kiss_worker_qt
  "kiss_worker_qt_webchannel_resource"
  PREFIX "/qtwebchannel"
  FILES "${CMAKE_CURRENT_BINARY_DIR}/qwebchannel.js"
)
target_link_libraries(kiss_worker_qt PRIVATE
  kiss_pi_bridge
  Qt6::Core
  Qt6::Widgets
  Qt6::WebChannel
  Qt6::WebEngineWidgets
)

add_executable(fake_pi
  tests/fake_pi.cpp
)
target_link_libraries(fake_pi PRIVATE Qt6::Core)

add_executable(json_line_parser_test
  tests/json_line_parser_test.cpp
)
target_link_libraries(json_line_parser_test PRIVATE kiss_pi_bridge Qt6::Core Qt6::Test)
add_test(NAME json_line_parser_test COMMAND json_line_parser_test)

add_executable(pi_process_test
  tests/pi_process_test.cpp
)
target_link_libraries(pi_process_test PRIVATE kiss_pi_bridge Qt6::Core Qt6::Test)
add_dependencies(pi_process_test fake_pi)
add_test(NAME pi_process_test COMMAND pi_process_test)
set_tests_properties(pi_process_test PROPERTIES
  ENVIRONMENT "FAKE_PI_PROGRAM=$<TARGET_FILE:fake_pi>"
)

add_executable(agent_bridge_test
  tests/agent_bridge_test.cpp
)
target_link_libraries(agent_bridge_test PRIVATE kiss_pi_bridge Qt6::Core Qt6::Test)
add_dependencies(agent_bridge_test fake_pi)
add_test(NAME agent_bridge_test COMMAND agent_bridge_test)
set_tests_properties(agent_bridge_test PROPERTIES
  ENVIRONMENT "FAKE_PI_PROGRAM=$<TARGET_FILE:fake_pi>"
)

add_executable(storage_paths_test
  tests/storage_paths_test.cpp
)
target_link_libraries(storage_paths_test PRIVATE kiss_pi_bridge Qt6::Core Qt6::Test)
add_test(NAME storage_paths_test COMMAND storage_paths_test)

add_executable(jsonc_test
  tests/jsonc_test.cpp
)
target_link_libraries(jsonc_test PRIVATE kiss_pi_bridge Qt6::Core Qt6::Test)
add_test(NAME jsonc_test COMMAND jsonc_test)
