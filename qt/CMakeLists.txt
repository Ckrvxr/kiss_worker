cmake_minimum_required(VERSION 3.21)

project(kiss_worker_qt LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_AUTOMOC ON)

find_package(Qt6 REQUIRED COMPONENTS Core Network Test Widgets WebChannel WebEngineWidgets)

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
  src/PiControlProcess.cpp
  src/PiControlProcess.h
  src/PiLaunchOptions.h
  src/AgentBridge.cpp
  src/AgentBridge.h
  src/StoragePaths.cpp
  src/StoragePaths.h
)
configure_file("${CMAKE_CURRENT_SOURCE_DIR}/src/pi-control.mjs"
  "${CMAKE_CURRENT_BINARY_DIR}/pi-control.mjs" COPYONLY)
configure_file("${CMAKE_CURRENT_SOURCE_DIR}/src/model-access.mjs"
  "${CMAKE_CURRENT_BINARY_DIR}/model-access.mjs" COPYONLY)
target_compile_definitions(kiss_pi_bridge PRIVATE
  KISS_WORKER_PI_SIDECAR_SCRIPT="${CMAKE_CURRENT_BINARY_DIR}/pi-control.mjs"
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

add_executable(json_line_parser_test
  tests/json_line_parser_test.cpp
)
target_link_libraries(json_line_parser_test PRIVATE kiss_pi_bridge Qt6::Core Qt6::Test)
add_test(NAME json_line_parser_test COMMAND json_line_parser_test)

add_executable(pi_node_sidecar_test
  tests/pi_node_sidecar_test.cpp
)
target_link_libraries(pi_node_sidecar_test PRIVATE kiss_pi_bridge Qt6::Core Qt6::Network Qt6::Test)
add_test(NAME pi_node_sidecar_test COMMAND pi_node_sidecar_test)

add_executable(agent_bridge_test
  tests/agent_bridge_test.cpp
)
target_link_libraries(agent_bridge_test PRIVATE kiss_pi_bridge Qt6::Core Qt6::Test)
add_test(NAME agent_bridge_test COMMAND agent_bridge_test)
set_tests_properties(agent_bridge_test PROPERTIES
  ENVIRONMENT "KISS_WORKER_PI_SIDECAR_SCRIPT=${CMAKE_CURRENT_SOURCE_DIR}/tests/fake_node_sidecar.mjs"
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
