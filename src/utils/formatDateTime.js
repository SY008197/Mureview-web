export function formatReviewDateTime(createdAt) {
  if (!createdAt) return "방금 전";

  let date;
  if (typeof createdAt.toDate === "function") {
    date = createdAt.toDate();
  } else if (typeof createdAt.seconds === "number") {
    date = new Date(createdAt.seconds * 1000);
  } else {
    date = new Date(createdAt);
  }

  if (Number.isNaN(date.getTime())) return "";

  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");

  return `${yyyy}.${mm}.${dd} ${hh}:${min}`;
}