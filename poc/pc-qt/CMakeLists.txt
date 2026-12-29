# Prueba de T-Max PC propia con Qt (ADR-0012). Antes de compilar: npm ci && npm run preparar
cmake_minimum_required(VERSION 3.28)
project(tmax-qt VERSION 0.5.0 LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_AUTOMOC ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
find_package(Qt6 6.4 REQUIRED COMPONENTS Quick Qml Network OpenGL Sql)

if(UNIX AND NOT APPLE)
  find_package(Qt6 6.4 REQUIRED COMPONENTS DBus) # para que la pantalla no se apague mientras se ve algo
endif()

# La caja de los plugins: QuickJS-ng 0.19.0 (MIT), un motor de JavaScript chico que va dentro del programa.
include(FetchContent)
set(QJS_ENABLE_INSTALL OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
FetchContent_Declare(quickjs GIT_REPOSITORY https://github.com/quickjs-ng/quickjs GIT_TAG 1be9d97be830a174ac53ff64fa3d819d264c62df EXCLUDE_FROM_ALL)
FetchContent_MakeAvailable(quickjs)

# Para guías .gz: el zlib que trae Qt (Windows) o el del sistema (Linux)
find_package(Qt6 QUIET OPTIONAL_COMPONENTS ZlibPrivate)
if(TARGET Qt6::ZlibPrivate)
  set(ZLIB_LISTO Qt6::ZlibPrivate)
else()
  find_package(ZLIB REQUIRED)
  set(ZLIB_LISTO ZLIB::ZLIB)
endif()

qt_add_executable(tmax-qt WIN32 src/main.cpp src/mpvlib.cpp src/mpvitem.cpp src/cerebro.cpp src/control.cpp src/guia.cpp
  src/base.cpp src/registro.cpp src/cajas.cpp src/grabador.cpp src/cajas.h src/grabador.h src/base.h src/filas.h src/registro.h
  src/mpvitem.h src/cerebro.h src/control.h)
file(GLOB QMLS RELATIVE ${CMAKE_SOURCE_DIR} CONFIGURE_DEPENDS qml/*.qml)
qt_add_resources(tmax-qt recursos PREFIX / FILES ${QMLS} js/caja.js gen/cerebro.js gen/vod.js gen/Manrope-Regular.ttf gen/Manrope-SemiBold.ttf gen/Manrope-Bold.ttf gen/icono.png)
target_include_directories(tmax-qt PRIVATE terceros/mpv)
target_compile_definitions(tmax-qt PRIVATE VERSION_APP="${PROJECT_VERSION}")
target_link_libraries(tmax-qt PRIVATE Qt6::Quick Qt6::Qml Qt6::Network Qt6::OpenGL Qt6::Sql qjs ${ZLIB_LISTO})
if(UNIX AND NOT APPLE)
  target_link_libraries(tmax-qt PRIVATE Qt6::DBus)
endif()

qt_add_executable(prueba-guia prueba/guia.cpp src/guia.cpp)
target_link_libraries(prueba-guia PRIVATE Qt6::Core ${ZLIB_LISTO})
if(MSVC)
  target_compile_options(prueba-guia PRIVATE /utf-8)
  target_compile_options(tmax-qt PRIVATE /utf-8)
endif()

install(TARGETS tmax-qt RUNTIME DESTINATION bin)
if(UNIX AND NOT APPLE)
  install(FILES linux/tmax-qt.desktop DESTINATION share/applications)
  install(FILES gen/icono.png DESTINATION share/pixmaps RENAME tmax-qt.png)
  set(CPACK_GENERATOR DEB)
  set(CPACK_PACKAGE_NAME tmax-qt)
  set(CPACK_PACKAGE_CONTACT "muguiwara23")
  set(CPACK_PACKAGE_DESCRIPTION_SUMMARY "T-Max PC con Qt (prueba)")
  set(CPACK_DEBIAN_FILE_NAME T-Max-Qt-Linux.deb)
  # Usa el Qt y el mpv del sistema: por eso pesa muy poco. Ubuntu/Lubuntu 24.04 o más nuevo.
  set(CPACK_DEBIAN_PACKAGE_SHLIBDEPS ON)
  set(CPACK_DEBIAN_PACKAGE_DEPENDS "libmpv2, libqt6sql6-sqlite, libqt6svg6, qml6-module-qtquick, qml6-module-qtquick-window, qml6-module-qtquick-dialogs, qml6-module-qt-labs-folderlistmodel, qml6-module-qtquick-controls, qml6-module-qtquick-layouts, qml6-module-qtquick-templates, qml6-module-qtqml, qml6-module-qtqml-models, qml6-module-qtqml-workerscript, qt6-qpa-plugins")
  include(CPack)
endif()
