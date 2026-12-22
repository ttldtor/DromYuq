# Copyright 2026 ttldtor
# SPDX-License-Identifier: BSL-1.0

# CMake supplies the source root, generated manifest, native library and
# destination XPI. A failed operation leaves an existing XPI intact.
cmake_minimum_required(VERSION 4.4)

foreach(argument IN ITEMS SOURCE_ROOT MANIFEST NATIVE_LIBRARY OUTPUT)
  if(NOT DEFINED ${argument} OR "${${argument}}" STREQUAL "")
    message(FATAL_ERROR "Missing packaging input: ${argument}")
  endif()
endforeach()

get_filename_component(output_absolute "${OUTPUT}" ABSOLUTE)
get_filename_component(output_directory "${output_absolute}" DIRECTORY)
get_filename_component(output_name "${output_absolute}" NAME)
file(REAL_PATH "${output_directory}" output_root)
set(output_absolute "${output_root}/${output_name}")
get_filename_component(library_name "${NATIVE_LIBRARY}" NAME)
if(library_name STREQUAL "")
  message(FATAL_ERROR "The native library has no filename.")
endif()

set(extension_files
  bootstrap.js
  chrome.manifest
  status.xul
  status.js
  filter-import.jsm
  filter-activity.jsm
  cosmetic.jsm
  scriptlets.jsm
  node-text-scriptlets.jsm
  attribute-scriptlets.jsm
  xhr-scriptlets.jsm
  hostname-scopes.jsm
  html-filters.jsm
  html-response.jsm
  procedural-text.jsm
  procedural-xpath.jsm
  dynamic.jsm
  document-blocking.jsm
  popup-policy.jsm
  blocked-document.xul
  blocked-document.js)
set(members install.rdf ${extension_files} LICENSE "${library_name}")
set(unique_members ${members})
list(REMOVE_DUPLICATES unique_members)
list(LENGTH members member_count)
list(LENGTH unique_members unique_count)
if(NOT member_count EQUAL unique_count)
  message(FATAL_ERROR "The native library conflicts with another package member.")
endif()

string(RANDOM LENGTH 24 ALPHABET 0123456789abcdef nonce)
set(stage "${output_root}/.dromyuq-package-${nonce}")
if(EXISTS "${stage}" OR IS_SYMLINK "${stage}")
  message(FATAL_ERROR "The temporary package directory already exists.")
endif()
file(MAKE_DIRECTORY "${stage}" RESULT mkdir_result)
if(NOT mkdir_result STREQUAL "0")
  message(FATAL_ERROR "Could not create package directory: ${mkdir_result}")
endif()

set(error "")
foreach(member IN LISTS members)
  if(member STREQUAL "install.rdf")
    set(input "${MANIFEST}")
  elseif(member STREQUAL "LICENSE")
    set(input "${SOURCE_ROOT}/LICENSE")
  elseif(member STREQUAL library_name)
    set(input "${NATIVE_LIBRARY}")
  else()
    set(input "${SOURCE_ROOT}/extension/${member}")
  endif()

  file(COPY_FILE "${input}" "${stage}/${member}" RESULT copy_result)
  if(NOT copy_result STREQUAL "0")
    set(error "Could not stage ${member}: ${copy_result}")
    break()
  endif()
endforeach()

if(error STREQUAL "")
  set(temporary_archive "${stage}/package.xpi.tmp")
  execute_process(
    COMMAND "${CMAKE_COMMAND}" -E tar cf "${temporary_archive}" --format=zip -- ${members}
    WORKING_DIRECTORY "${stage}"
    RESULT_VARIABLE archive_result
    ERROR_VARIABLE archive_error)
  if(NOT archive_result STREQUAL "0")
    set(error "Could not create the XPI: ${archive_error}")
  endif()
endif()

if(error STREQUAL "")
  file(RENAME "${temporary_archive}" "${output_absolute}" RESULT rename_result)
  if(NOT rename_result STREQUAL "0")
    set(error "Could not publish the XPI: ${rename_result}")
  endif()
endif()

# Only remove the generated staging directory inside the output directory.
file(REAL_PATH "${stage}" stage_resolved)
get_filename_component(stage_parent "${stage_resolved}" DIRECTORY)
if(NOT stage_resolved STREQUAL stage OR NOT stage_parent STREQUAL output_root)
  message(FATAL_ERROR "The generated package directory changed during packaging.")
endif()
file(REMOVE_RECURSE "${stage_resolved}")
if(NOT error STREQUAL "")
  message(FATAL_ERROR "${error}")
endif()
