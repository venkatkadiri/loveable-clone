import React from 'react';

const Header = ({ title, navItems }) => {
  return (
    <header className='bg-blue-800 text-white p-4'>
      <h1 className='text-2xl'>{title}</h1>
      <nav>
        <ul className='flex space-x-4'>
          {navItems.map((item) => (
            <li key={item}><a href={`/${item.toLowerCase()}`} className='hover:underline'>{item}</a></li>
          ))}
        </ul>
      </nav>
    </header>
  );
};

export default Header;