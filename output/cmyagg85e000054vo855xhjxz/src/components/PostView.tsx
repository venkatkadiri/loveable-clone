import React, { useState } from 'react';

const PostView = ({ post }) => {
  const [comments, setComments] = useState([]);

  const submitComment = (comment) => {
    setComments([...comments, comment]);
  };

  return (
    <div>
      <h1 className='text-2xl font-bold'>{post.title}</h1>
      <div className='my-4'>{post.content}</div>
      <div>
        <h3 className='font-semibold'>Comments</h3>
        {comments.map((c, index) => (
          <div key={index} className='border-b py-2'>{c.user}: {c.comment}</div>
        ))}
      </div>
    </div>
  );
};

export default PostView;