const total = document.querySelector("#total");
const status = document.querySelector("#status");
const accounts = document.querySelector("#accounts");
const updated = document.querySelector("#updated");
const button = document.querySelector("#refresh");
const number = (value) => Number(value).toLocaleString(undefined,{maximumFractionDigits:7});

async function refresh() {
  button.disabled = true;
  status.classList.remove("error");
  status.textContent = "Checking account balances…";
  try {
    const response = await fetch("/api/total",{cache:"no-store"});
    if (!response.ok) throw new Error(response.status === 503 ? "No registered wallets or database unavailable" : "Balance service unavailable");
    const data = await response.json();
    if (data.totalXlm === null) throw new Error("No account balances could be verified");
    total.innerHTML = number(data.totalXlm) + ' <span class="unit">XLM</span>';
    accounts.textContent = "Verified accounts: " + data.verifiedAccounts + " / " + data.totalAccounts;
    updated.textContent = "Last checked: " + new Date(data.checkedAt).toLocaleTimeString();
    if (data.status === "complete") {
      status.textContent = "All registered accounts verified";
    } else {
      status.textContent = "PARTIAL TOTAL — some accounts could not be verified";
      status.classList.add("error");
    }
  } catch (error) {
    total.innerHTML = '— <span class="unit">XLM</span>';
    status.textContent = error.message;
    status.classList.add("error");
  } finally {
    button.disabled = false;
  }
}
button.addEventListener("click",refresh);
refresh();
setInterval(()=>{if(document.visibilityState==="visible")refresh()},45000);
