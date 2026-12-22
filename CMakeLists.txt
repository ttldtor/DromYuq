# Copyright 2026 ttldtor
# SPDX-License-Identifier: BSL-1.0

cmake_minimum_required(VERSION 4.4)
project(DromYuq VERSION 0.3.0 LANGUAGES C CXX)

if(NOT CMAKE_SYSTEM_NAME MATCHES "^(Windows|Linux|Darwin)$" OR NOT CMAKE_SIZEOF_VOID_P EQUAL 8)
  message(FATAL_ERROR "DromYuq requires a supported 64-bit platform.")
endif()

if(APPLE AND CMAKE_OSX_ARCHITECTURES)
  list(LENGTH CMAKE_OSX_ARCHITECTURES architecture_count)
  if(NOT architecture_count EQUAL 1)
    message(FATAL_ERROR "Build one macOS architecture per XPI.")
  endif()
endif()

include(CheckCXXSourceCompiles)
check_cxx_source_compiles([=[
  #if !defined(_M_X64) && !defined(__x86_64__)
  #error x64 required
  #endif
  int main() {}
]=] DROMYUQ_TARGET_X64)
check_cxx_source_compiles([=[
  #if !defined(__aarch64__) && !defined(__arm64__)
  #error aarch64 required
  #endif
  int main() {}
]=] DROMYUQ_TARGET_ARM64)
if(DROMYUQ_TARGET_X64 AND NOT DROMYUQ_TARGET_ARM64)
  set(DROMYUQ_ARCH x86_64)
elseif(DROMYUQ_TARGET_ARM64 AND NOT DROMYUQ_TARGET_X64 AND NOT WIN32)
  set(DROMYUQ_ARCH aarch64)
else()
  message(FATAL_ERROR "Unsupported or ambiguous compiler architecture.")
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
target_sources(dromyuq_rules PUBLIC FILE_SET CXX_MODULES FILES src/rules.cppm src/regex.cppm)
add_library(dromyuq SHARED src/bridge.cpp)
set_target_properties(dromyuq PROPERTIES
  CXX_VISIBILITY_PRESET hidden
  VISIBILITY_INLINES_HIDDEN YES)
target_link_libraries(dromyuq PRIVATE dromyuq_rules)
target_include_directories(dromyuq PUBLIC include)
target_compile_definitions(dromyuq PRIVATE DROMYUQ_BUILD_DLL)
if(WIN32)
  set(DROMYUQ_TARGET_PLATFORM WINNT_x86_64-msvc)
elseif(APPLE)
  set(DROMYUQ_TARGET_PLATFORM Darwin_${DROMYUQ_ARCH}-gcc3)
else()
  set(DROMYUQ_TARGET_PLATFORM Linux_${DROMYUQ_ARCH}-gcc3)
endif()

set(DROMYUQ_RC_NUMBER 1)
set(DROMYUQ_XPI_VERSION "${PROJECT_VERSION}pre${DROMYUQ_RC_NUMBER}")
set(DROMYUQ_RELEASE_TAG "" CACHE STRING "Release tag for this package build")
if(DROMYUQ_RELEASE_TAG)
  string(REPLACE "." "[.]" tag_version "${PROJECT_VERSION}")
  if(DROMYUQ_RELEASE_TAG MATCHES "^v${tag_version}(-test[.][0-9]+)?$")
    set(DROMYUQ_XPI_VERSION "${PROJECT_VERSION}")
  elseif(NOT DROMYUQ_RELEASE_TAG STREQUAL "v${PROJECT_VERSION}-rc.${DROMYUQ_RC_NUMBER}")
    message(FATAL_ERROR "Release tag does not match the project version and release candidate number.")
  endif()
endif()
option(DROMYUQ_STABLE_UPDATES "Use the official DromYuq stable update feed" OFF)
set(DROMYUQ_UPDATE_ELEMENT "")
if(DROMYUQ_STABLE_UPDATES)
  if(NOT DROMYUQ_RELEASE_TAG STREQUAL "v${PROJECT_VERSION}")
    message(FATAL_ERROR "Stable updates require the exact stable release tag for this project version.")
  endif()
  string(TOLOWER "${CMAKE_SYSTEM_NAME}" update_os)
  if(APPLE)
    set(update_os macos)
  endif()
  if(DROMYUQ_TARGET_X64)
    set(update_arch x64)
  else()
    set(update_arch arm64)
  endif()
  set(update_root "https://github.com/ttldtor/DromYuq/releases/latest/download")
  set(DROMYUQ_UPDATE_ELEMENT "    <em:updateURL>${update_root}/update-${update_os}-${update_arch}.rdf</em:updateURL>\n")
endif()
configure_file(extension/install.rdf.in extension/install.rdf @ONLY)
set(xpi "${CMAKE_CURRENT_BINARY_DIR}/DromYuq-${DROMYUQ_XPI_VERSION}-$<CONFIG>.xpi")
add_custom_target(package_xpi
  COMMAND "${CMAKE_COMMAND}"
    "-DSOURCE_ROOT=${PROJECT_SOURCE_DIR}"
    "-DMANIFEST=${CMAKE_CURRENT_BINARY_DIR}/extension/install.rdf"
    "-DNATIVE_LIBRARY=$<TARGET_FILE:dromyuq>"
    "-DOUTPUT=${xpi}"
    -P "${PROJECT_SOURCE_DIR}/cmake/Pack.cmake"
  DEPENDS dromyuq VERBATIM)

include(CTest)
if(BUILD_TESTING)
  add_executable(core_test tests/core.cpp)
  target_link_libraries(core_test PRIVATE dromyuq_rules)
  add_test(NAME core COMMAND core_test)

  add_executable(import_diagnostics tests/import_diagnostics.cpp)
  target_link_libraries(import_diagnostics PRIVATE dromyuq_rules)
  add_test(NAME import_diagnostics_help COMMAND import_diagnostics --help)
  set_tests_properties(import_diagnostics_help PROPERTIES PASS_REGULAR_EXPRESSION "Usage: import_diagnostics")

  add_executable(regex_test tests/regex.cpp)
  target_link_libraries(regex_test PRIVATE dromyuq_rules)
  add_test(NAME regex COMMAND regex_test)

  add_executable(abi_test tests/abi.c)
  target_link_libraries(abi_test PRIVATE dromyuq)
  add_test(NAME abi COMMAND abi_test)

  add_test(NAME package_xpi_contract
    COMMAND "${CMAKE_COMMAND}"
      "-DSOURCE_ROOT=${PROJECT_SOURCE_DIR}"
      "-DMANIFEST=${CMAKE_CURRENT_BINARY_DIR}/extension/install.rdf"
      "-DNATIVE_LIBRARY=$<TARGET_FILE:dromyuq>"
      "-DOUTPUT=${CMAKE_CURRENT_BINARY_DIR}/package-contract-$<CONFIG>.xpi"
      -P "${PROJECT_SOURCE_DIR}/tests/check_package.cmake")

  find_package(Python3 3.10 QUIET COMPONENTS Interpreter)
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
