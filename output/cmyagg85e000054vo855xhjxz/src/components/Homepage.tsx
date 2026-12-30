import React from 'react';
import PostCard from './PostCard';

const Homepage = () => {
  const posts = [
    {
      title: 'How to Build a Responsive Site: Tips and Tricks',
      excerpt: 'Learn how to create responsive websites that work on all devices.',
      imageUrl: 'https://via.placeholder.com/400',
      date: '2023-03-01'
    },
    {
      title: 'Understanding React Hooks',
      excerpt: 'An overview of React Hooks and how to use them.',
      imageUrl: 'https://via.placeholder.com/400',
      date: '2023-03-05'
    }
  ];

  return (
    <div className='grid grid-cols-1 md:grid-cols-2 gap-4'>
      {posts.map((post, index) => (
        <PostCard key={index} {...post} />
      ))}
    </div>
  );
};

export default Homepage;