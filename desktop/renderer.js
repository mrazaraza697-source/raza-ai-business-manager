const chooseButton = document.getElementById("choose");
const searchButton = document.getElementById("search");
const queryInput = document.getElementById("query");
const folderLabel = document.getElementById("folder");
const statusLabel = document.getElementById("status");
const resultsList = document.getElementById("results");

let selectedFolder = null;

chooseButton.addEventListener("click", async () => {
  try {
    const folder = await window.razaDesktop.chooseFolder();
    if (!folder) return;
    selectedFolder = folder;
    folderLabel.textContent = folder;
    statusLabel.textContent = "Folder selected. Enter a name to search.";
    resultsList.replaceChildren();
  } catch (error) {
    statusLabel.textContent = error.message || "Could not choose folder.";
  }
});

async function runSearch() {
  if (!selectedFolder) {
    statusLabel.textContent = "Please choose a folder first.";
    return;
  }
  const query = queryInput.value.trim();
  if (!query) {
    statusLabel.textContent = "Enter a file or folder name.";
    return;
  }
  searchButton.disabled = true;
  statusLabel.textContent = "Searching selected folder...";
  resultsList.replaceChildren();
  try {
    const results = await window.razaDesktop.searchFiles(selectedFolder, query);
    for (const item of results) {
      const li = document.createElement("li");
      const title = document.createElement("strong");
      const location = document.createElement("span");
      title.textContent = item.type + ": " + item.name;
      location.textContent = item.path;
      li.append(title, location);
      resultsList.append(li);
    }
    statusLabel.textContent = results.length
      ? results.length + " result(s) found."
      : "No matching names found.";
  } catch (error) {
    statusLabel.textContent = error.message || "Search failed.";
  } finally {
    searchButton.disabled = false;
  }
}

searchButton.addEventListener("click", runSearch);
queryInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") runSearch();
});
