// Registra las listas nativas de TV en vivo (ver TmaxListView.kt y src/NativeList.tsx).
package expo.modules.tmaxtv.lists

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TmaxListsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TmaxLists")

    View(TmaxListView::class) {
      Events("onAction", "onVisible", "onCursor")
      Prop("kind") { v: TmaxListView, k: String ->
        v.kind = when (k) {
          "groups" -> Kind.GROUPS
          "sideGroups" -> Kind.SIDE_GROUPS
          "sideChannels" -> Kind.SIDE_CHANNELS
          else -> Kind.GUIDE
        }
      }
      Prop("look") { v: TmaxListView, s: String -> v.styleJson = s }
      Prop("listId") { v: TmaxListView, s: String -> v.listId = s }
      Prop("rows") { v: TmaxListView, s: String -> v.rowsData = s }
      Prop("progs") { v: TmaxListView, s: String -> v.progsData = s }
      Prop("activeId") { v: TmaxListView, s: String -> v.activeId = s }
      Prop("aim") { v: TmaxListView, s: String -> v.aim = s }
      OnViewDidUpdateProps { v: TmaxListView -> v.commit() }
    }
  }
}
