# Copyright 2026 ttldtor
# SPDX-License-Identifier: BSL-1.0

cmake_minimum_required(VERSION 4.4)
project(DromYuq VERSION 0.1.0 LANGUAGES C CXX)

if(NOT CMAKE_SYSTEM_NAME MATCHES "^(Windows|Linux)$" OR NOT CMAKE_SIZEOF_VOID_P EQUAL 8)
  message(FATAL_ERROR "DromYuq supports Windows and Linux x64.")
endif()

include(CheckCXXSourceCompiles)
check_cxx_source_compiles([=[
  #if !defined(_M_X64) && !defined(__x86_64__)
  #error x64 required
  #endif
  int main() {}
]=] DROMYUQ_TARGET_X64)
if(NOT DROMYUQ_TARGET_X64)
  message(FATAL_ERROR "The Pale Moon native library requires the x64 compiler target.")
endif()

set(CMAKE_CXX_STANDARD 26)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

add_library(dromyuq_rules STATIC)
set_target_properties(dromyuq_rules PROPERTIES
  POSITION_INDEPENDENT_CODE ON
  CXX_VISIBILITY_PRESET hidden
  VISIBILITY_INLINES_HIDDEN YES)
target_sources(dromyuq_rules PUBLIC FILE_SET CXX_MODULES FILES src/rules.cppm)
add_library(dromyuq SHARED src/bridge.cpp)
set_target_properties(dromyuq PROPERTIES
  CXX_VISIBILITY_PRESET hidden
  VISIBILITY_INLINES_HIDDEN YES)
target_link_libraries(dromyuq PRIVATE dromyuq_rules)
target_include_directories(dromyuq PUBLIC include)
target_compile_definitions(dromyuq PRIVATE DROMYUQ_BUILD_DLL)
if(WIN32)
  set(DROMYUQ_TARGET_PLATFORM WINNT_x86_64-msvc)
else()
  set(DROMYUQ_TARGET_PLATFORM Linux_x86_64-gcc3)
endif()

configure_file(extension/install.rdf.in extension/install.rdf @ONLY)
set(stage "${CMAKE_CURRENT_BINARY_DIR}/xpi/$<CONFIG>")
set(xpi "${CMAKE_CURRENT_BINARY_DIR}/DromYuq-${PROJECT_VERSION}-$<CONFIG>.xpi")
find_package(Python3 3.10 QUIET COMPONENTS Interpreter)
if(Python3_Interpreter_FOUND)
  add_custom_target(package_xpi
    COMMAND ${CMAKE_COMMAND} -E make_directory "${stage}/native"
    COMMAND ${CMAKE_COMMAND} -E copy_if_different
      "${CMAKE_CURRENT_BINARY_DIR}/extension/install.rdf"
      "${PROJECT_SOURCE_DIR}/extension/bootstrap.js"
      "${PROJECT_SOURCE_DIR}/LICENSE" "${stage}"
    COMMAND ${CMAKE_COMMAND} -E copy_if_different "$<TARGET_FILE:dromyuq>" "${stage}/native/$<TARGET_FILE_NAME:dromyuq>"
    COMMAND "${Python3_EXECUTABLE}" "${PROJECT_SOURCE_DIR}/cmake/Pack.py"
      "${stage}" "${xpi}" "$<TARGET_FILE_NAME:dromyuq>"
    DEPENDS dromyuq VERBATIM)
endif()

include(CTest)
if(BUILD_TESTING)
  add_executable(core_test tests/core.cpp)
  target_link_libraries(core_test PRIVATE dromyuq_rules)
  add_test(NAME core COMMAND core_test)

  add_executable(abi_test tests/abi.c)
  target_link_libraries(abi_test PRIVATE dromyuq)
  add_test(NAME abi COMMAND abi_test)

  if(Python3_Interpreter_FOUND)
    add_test(NAME palemoon_help COMMAND "${Python3_EXECUTABLE}"
      "${PROJECT_SOURCE_DIR}/tests/palemoon.py" --help)
    set_tests_properties(palemoon_help PROPERTIES PASS_REGULAR_EXPRESSION "usage: palemoon.py")
  endif()
endif()

find_package(Doxygen)
if(Doxygen_FOUND)
  set(DOXYGEN_PROJECT_NAME DromYuq)
  set(DOXYGEN_OUTPUT_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/docs")
  set(DOXYGEN_GENERATE_LATEX NO)
  set(DOXYGEN_WARN_AS_ERROR YES)
  set(DOXYGEN_WARN_NO_PARAMDOC YES)
  set(DOXYGEN_USE_MDFILE_AS_MAINPAGE docs/manual.md)
  doxygen_add_docs(docs docs/manual.md include/dromyuq/abi.h src/rules.cppm)
endif()
