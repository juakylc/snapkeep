/* global chrome */

/**
 * Configure the extension action to open Snapkeep's Side Panel when clicked.
 */
chrome.runtime.onInstalled.addListener(() => {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(error => {
        console.error("Unable to configure the Side Panel action", error)
    })
})
