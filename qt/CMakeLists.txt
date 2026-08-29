cmake_minimum_required(VERSION 3.21)

project(kiss_worker_qt LANGUAGES CXX)

if(APPLE)
  enable_language(OBJCXX)
endif()

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_AUTOMOC ON)

find_package(Qt6 6.9 REQUIRED COMPONENTS Core Network Test Widgets WebChannel WebEngineWidgets)

find_file(QT_WEBCHANNEL_JS qwebchannel.js
  PATHS "${Qt6_DIR}/../../../share/qt6/webchannel"
  REQUIRED
)
configure_file("${QT_WEBCHANNEL_JS}" "${CMAKE_CURRENT_BINARY_DIR}/qwebchannel.js" COPYONLY)
set_source_files_properties("${CMAKE_CURRENT_BINARY_DIR}/qwebchannel.js"
  PROPERTIES QT_RESOURCE_ALIAS "qwebchannel.js"
)

enable_testing()

set(KISS_WORKER_SHELL_SOURCES
  src/NativeShell.cpp
  src/NativeShell.h
  src/NodeProcessManager.cpp
  src/NodeProcessManager.h
)
if(APPLE)
  list(APPEND KISS_WORKER_SHELL_SOURCES
    src/MacWindowChrome.mm
    src/MacWindowChrome.h
  )
endif()

add_library(kiss_worker_shell STATIC ${KISS_WORKER_SHELL_SOURCES})
target_link_libraries(kiss_worker_shell PUBLIC Qt6::Core Qt6::Widgets Qt6::Network Qt6::WebChannel)
if(APPLE)
  target_link_libraries(kiss_worker_shell PUBLIC "-framework AppKit")
endif()
target_include_directories(kiss_worker_shell PUBLIC src)

add_executable(kiss_worker_qt
  src/main.cpp
)
qt_add_resources(kiss_worker_qt
  "kiss_worker_qt_webchannel_resource"
  PREFIX "/qtwebchannel"
  FILES "${CMAKE_CURRENT_BINARY_DIR}/qwebchannel.js"
)
target_link_libraries(kiss_worker_qt PRIVATE
  kiss_worker_shell
  Qt6::Core
  Qt6::Widgets
  Qt6::WebChannel
  Qt6::WebEngineWidgets
)

add_executable(native_shell_test
  tests/native_shell_test.cpp
)
target_link_libraries(native_shell_test PRIVATE kiss_worker_shell Qt6::Core Qt6::Widgets Qt6::Test)
add_test(NAME native_shell_test COMMAND native_shell_test)

add_executable(node_process_manager_test
  tests/node_process_manager_test.cpp
)
target_compile_definitions(node_process_manager_test PRIVATE
  KISS_WORKER_TEST_FAKE_NODE_SERVER="${CMAKE_CURRENT_SOURCE_DIR}/tests/fake_node_server.mjs"
)
target_link_libraries(node_process_manager_test PRIVATE kiss_worker_shell Qt6::Core Qt6::Network Qt6::Test)
add_test(NAME node_process_manager_test COMMAND node_process_manager_test)
