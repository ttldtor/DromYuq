# Copyright 2026 ttldtor
# SPDX-License-Identifier: BSL-1.0

execute_process(COMMAND "${CMAKE_COMMAND}" -E tar cf "${xpi}" --format=zip --
  install.rdf bootstrap.js LICENSE "native/${native}"
  WORKING_DIRECTORY "${stage}" COMMAND_ERROR_IS_FATAL ANY)
