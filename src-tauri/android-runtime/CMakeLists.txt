cmake_minimum_required(VERSION 3.22)
project(phi_linux_engine C ASM)

if(NOT ANDROID)
    message(FATAL_ERROR "Build the bundled engine with the Android NDK toolchain")
endif()
find_package(Python3 REQUIRED COMPONENTS Interpreter)

include("${ENGINE_SOURCES}/proot-sources.cmake")
set(PROOT_SRC "${ENGINE_SOURCES}/proot/src")
set(TALLOC_SRC "${ENGINE_SOURCES}/talloc")
file(WRITE "${CMAKE_CURRENT_BINARY_DIR}/build.h"
    "#define VERSION \"5.1.107.104-phi\"\n#define HAVE_PROCESS_VM\n#define HAVE_SECCOMP_FILTER\n")

add_library(talloc STATIC "${TALLOC_SRC}/talloc.c")
target_include_directories(talloc PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}")
target_compile_definitions(talloc PRIVATE _GNU_SOURCE)

add_executable(proot_loader "${PROOT_SRC}/loader/loader.c" "${PROOT_SRC}/loader/assembly.S")
target_include_directories(proot_loader PRIVATE "${PROOT_SRC}")
target_compile_options(proot_loader PRIVATE -O2 -fPIC -ffreestanding -fno-builtin
    -fno-stack-protector -fno-unwind-tables -fno-asynchronous-unwind-tables)
if(ANDROID_ABI STREQUAL "arm64-v8a")
    set(LOADER_ADDRESS 0x5400000000)
    # PRoot jumps to this symbol by offset; no relocation keeps it alive for GC.
    target_link_options(proot_loader PRIVATE -Wl,--undefined=pokedata_workaround)
elseif(ANDROID_ABI STREQUAL "armeabi-v7a")
    set(LOADER_ADDRESS 0x20000000)
elseif(ANDROID_ABI STREQUAL "x86_64")
    set(LOADER_ADDRESS 0x600000000000)
elseif(ANDROID_ABI STREQUAL "x86")
    set(LOADER_ADDRESS 0xa0000000)
    target_compile_options(proot_loader PRIVATE -mregparm=3)
else()
    message(FATAL_ERROR "Unsupported Android ABI: ${ANDROID_ABI}")
endif()
target_link_options(proot_loader PRIVATE -static -nostdlib -no-pie
    "-Wl,--rosegment,--build-id=none,-Ttext=${LOADER_ADDRESS},-z,noexecstack,-z,max-page-size=16384")
set_target_properties(proot_loader PROPERTIES OUTPUT_NAME libproot-loader SUFFIX .so)

if(ANDROID_ABI STREQUAL "arm64-v8a")
    add_custom_command(OUTPUT "${CMAKE_CURRENT_BINARY_DIR}/loader-info.c"
        COMMAND "${Python3_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/build.py"
            --loader-info "${CMAKE_NM}" "$<TARGET_FILE:proot_loader>"
            "${CMAKE_CURRENT_BINARY_DIR}/loader-info.c"
        DEPENDS proot_loader "${CMAKE_CURRENT_SOURCE_DIR}/build.py" VERBATIM)
    list(APPEND PROOT_SOURCES "${CMAKE_CURRENT_BINARY_DIR}/loader-info.c")
endif()
add_executable(proot ${PROOT_SOURCES})
# The pinned ashmem extension uses strcmp/memset without including their header.
set_source_files_properties("${PROOT_SRC}/extension/ashmem_memfd/ashmem_memfd.c"
    PROPERTIES COMPILE_OPTIONS "-include;string.h")
target_include_directories(proot PRIVATE "${PROOT_SRC}" "${TALLOC_SRC}" "${CMAKE_CURRENT_BINARY_DIR}")
target_compile_definitions(proot PRIVATE _GNU_SOURCE _FILE_OFFSET_BITS=64 ARG_MAX=131072
    PROOT_UNBUNDLE_LOADER="/unused")
target_compile_options(proot PRIVATE -O2 -fPIE)
target_link_libraries(proot PRIVATE talloc)
target_link_options(proot PRIVATE -pie -Wl,-z,noexecstack,-z,max-page-size=16384)
set_target_properties(proot PROPERTIES OUTPUT_NAME libproot SUFFIX .so)

install(TARGETS proot proot_loader RUNTIME DESTINATION .)
