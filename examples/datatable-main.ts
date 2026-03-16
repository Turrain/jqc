import $ from 'jquery';
(window as any).$ = $;
(window as any).jQuery = $;

import '../dataTable/jqc-datatable';
import { boot } from '../src/index';

// Generate sample data
const names = ['Alice', 'Bob', 'Charlie', 'Diana', 'Eve', 'Frank', 'Grace', 'Hank'];
const depts = ['Engineering', 'Marketing', 'Sales', 'HR', 'Finance'];

function generateData(count: number) {
  const data = [];
  for (let i = 1; i <= count; i++) {
    data.push({
      id: i,
      name: names[i % names.length] + ' ' + (Math.floor(i / names.length) + 1),
      email: `user${i}@example.com`,
      department: depts[i % depts.length],
      salary: 40000 + Math.floor(Math.random() * 80000),
    });
  }
  return data;
}

const columns = JSON.stringify([
  { key: 'id', label: 'ID', sortable: true },
  { key: 'name', label: 'Name', sortable: true, editable: true },
  { key: 'email', label: 'Email', sortable: true },
  { key: 'department', label: 'Dept', sortable: true },
  { key: 'salary', label: 'Salary', sortable: true },
]);

const data = JSON.stringify(generateData(100));

// Set columns and data as data-* attributes (auto-parsed by JQC)
$(() => {
  document.querySelectorAll('[data-scope="datatable"]').forEach(el => {
    el.setAttribute('data-columns', columns);
    el.setAttribute('data-data', data);
  });
  boot();
});
