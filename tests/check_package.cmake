# Copyright 2026 ttldtor
# SPDX-License-Identifier: BSL-1.0

# CTest passes the actual manifest and native library for this configuration.
cmake_minimum_required(VERSION 4.4)

set(packer "${SOURCE_ROOT}/cmake/Pack.cmake")
set(missing_manifest "${OUTPUT}.missing-rdf")
if(EXISTS "${missing_manifest}" OR IS_SYMLINK "${missing_manifest}")
  message(FATAL_ERROR "The package test's missing manifest input already exists.")
endif()

file(WRITE "${OUTPUT}" "previous archive")
execute_process(
  COMMAND "${CMAKE_COMMAND}" "-DSOURCE_ROOT=${SOURCE_ROOT}" "-DMANIFEST=${MANIFEST}"
    "-DNATIVE_LIBRARY=${NATIVE_LIBRARY}" "-DOUTPUT=${OUTPUT}" -P "${packer}"
  COMMAND_ERROR_IS_FATAL ANY)

execute_process(
  COMMAND "${CMAKE_COMMAND}" -E tar tf "${OUTPUT}"
  OUTPUT_VARIABLE archive_members
  OUTPUT_STRIP_TRAILING_WHITESPACE
  COMMAND_ERROR_IS_FATAL ANY)
string(REPLACE "\r\n" "\n" archive_members "${archive_members}")
string(REPLACE "\n" ";" archive_members "${archive_members}")
get_filename_component(native_name "${NATIVE_LIBRARY}" NAME)
set(expected
  install.rdf bootstrap.js chrome.manifest status.xul status.js filter-import.jsm filter-activity.jsm
  cosmetic.jsm procedural-text.jsm procedural-xpath.jsm hostname-scopes.jsm html-filters.jsm html-response.jsm
  scriptlets.jsm node-text-scriptlets.jsm attribute-scriptlets.jsm xhr-scriptlets.jsm
  dynamic.jsm document-blocking.jsm popup-policy.jsm
  blocked-document.xul blocked-document.js LICENSE "${native_name}")
list(SORT archive_members)
list(SORT expected)
if(NOT archive_members STREQUAL expected)
  message(FATAL_ERROR "The XPI must contain the expected flat list of members.")
endif()

file(SHA256 "${OUTPUT}" before)
execute_process(
  COMMAND "${CMAKE_COMMAND}" "-DSOURCE_ROOT=${SOURCE_ROOT}"
    "-DMANIFEST=${missing_manifest}" "-DNATIVE_LIBRARY=${NATIVE_LIBRARY}"
    "-DOUTPUT=${OUTPUT}" -P "${packer}"
  RESULT_VARIABLE failed_result
  ERROR_VARIABLE failed_error)
if(failed_result STREQUAL "0" OR NOT failed_error MATCHES "Could not stage install.rdf")
  message(FATAL_ERROR "Packaging did not reject the missing manifest at staging.")
endif()
file(SHA256 "${OUTPUT}" after)
if(NOT before STREQUAL after)
  message(FATAL_ERROR "A failed package build altered the previous XPI.")
endif()

file(REMOVE "${OUTPUT}")
